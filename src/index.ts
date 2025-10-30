import { TypedEmitter } from "tiny-typed-emitter";
import { CheckinResponse, Credentials, FidInstallationResponse, FidTokenResponse, GcmClientInfo, GcmRegisterResponse, PushMessage, PushNotificationServiceEvents, RawPushMessage } from "./interfaces";
import { logger } from "./utils/logger";
import { buildCheckinRequest, generateFid, parseCheckinResponse, sleep } from "./utils/checkin";
import * as qs from "qs";

export class PushNotificationService extends TypedEmitter<PushNotificationServiceEvents> {
    /**
     * Firebase properties
     */
    private APP_PACKAGE = "com.example.app";

    /**
     * Firebase properties
     */
    private APP_ID = "1:123456789:android:8a1e2f4c2e3b4e5f6d7a8b";

    /**
     * Firebase properties
     */
    private APP_SENDER_ID = "123456789";

    /**
     * Firebase properties
     */
    private APP_CERT_SHA1 = "AB:CD:EF:12:34:56:78:90:AB:CD:EF:12:34:56:78:90:AB:CD:EF:12:34";

    /**
     * Firebase properties
     */
    private FCM_PROJECT_ID = "my-fcm-project";

    /**
     * Firebase properties
     */
    private GOOGLE_API_KEY = "AIzaSyA-YourGoogleApiKeyHere";

    /**
     * Firebase properties
     */
    private AUTH_VERSION = "FIS_v2";

    pushClient: any;
    credentialsTimeout: NodeJS.Timeout | undefined;
    retryTimeout: NodeJS.Timeout | undefined;
    retryDelay = 0;
    credentials: Credentials | undefined;
    persistentIds: string[] | undefined;
    connected = false;
    connecting = false;
    got: any;

    private constructor() {
        super();
    }

    private async loadLibraries() {
        const { default: got } = await import("got");
        this.got = got;
    }

    static async initialize(): Promise<PushNotificationService> {
        const instance = new PushNotificationService();
        await instance.loadLibraries();
        return instance;
    }

    setFirebaseConfig({
        package_name,
        mobilesdk_app_id,
        sha1_fingerprint,
        project_number,
        project_id,
        api_key
    }: {
        package_name: string;
        mobilesdk_app_id: string;
        sha1_fingerprint: string;
        project_number: string;
        project_id: string;
        api_key: string;
    }): void {
        this.APP_PACKAGE = package_name;
        this.APP_ID = mobilesdk_app_id;
        this.APP_CERT_SHA1 = sha1_fingerprint;
        this.APP_SENDER_ID = project_number;
        this.FCM_PROJECT_ID = project_id;
        this.GOOGLE_API_KEY = api_key;
    }

    private buildExpiresAt(expiresIn: string): number {
        if (expiresIn.endsWith("ms")) {
            return new Date().getTime() + Number.parseInt(expiresIn.substring(0, expiresIn.length - 2));
        }
        else if (expiresIn.endsWith("s")) {
            return new Date().getTime() + Number.parseInt(expiresIn.substring(0, expiresIn.length - 1)) * 1000;
        }
        throw new Error("Unknown expiresIn-format");
    }

    private getShortUrl(url: URL, prefixUrl: string): string {
        return url.toString().replace(prefixUrl, "");
    }

    public async registerFid(fid: string): Promise<FidInstallationResponse> {
        const url = `https://firebaseinstallations.googleapis.com/v1/projects/${this.FCM_PROJECT_ID}/installations`;
        try {
            const response = await this.got(url, {
                method: "post",
                json: {
                    fid: fid,
                    appId: `${this.APP_ID}`,
                    authVersion: `${this.AUTH_VERSION}`,
                    sdkVersion: "a:16.3.1",
                },
                headers: {
                    "X-Android-Package": `${this.APP_PACKAGE}`,
                    "X-Android-Cert": `${this.APP_CERT_SHA1}`,
                    "x-goog-api-key": `${this.GOOGLE_API_KEY}`,
                },
                responseType: "json",
                http2: false,
                throwHttpErrors: false,
                retry: {
                    limit: 3,
                    methods: ["POST"]
                },
                hooks: {
                    beforeError: [
                        (error: any) => {
                            logger.error("Register FID - Before Error Hook", { error: error, fid: fid });
                            return error;
                        }
                    ]
                }
            });
            if (response.statusCode == 200) {
                const result = response.body;
                return {
                    ...result,
                    authToken: {
                        ...result.authToken,
                        expiresAt: this.buildExpiresAt(result.authToken.expiresIn),
                    },
                };
            }
            else {
                logger.error("Register FID - Status return code not 200", { status: response.statusCode, statusText: response.statusMessage, data: response.body });
                throw new Error(`FID registration failed with status code ${response.statusCode}`);
            }
        }
        catch (err: any) {
            logger.error("Register FID - Generic Error", { error: err, fid: fid });
            throw new Error(`FID registration failed: ${err.message}`);
        }
    }

    private async refreshAuthToken(fid: string, refreshToken: string): Promise<FidTokenResponse> {
        const url = `https://firebaseinstallations.googleapis.com/v1/projects/${this.FCM_PROJECT_ID}/installations/${fid}/authTokens:generate`;
        try {
            const response = await this.got(url, {
                method: "post",
                json: {
                    installation: {
                        appId: `${this.APP_ID}`,
                        sdkVersion: "a:16.3.1",
                    }
                },
                headers: {
                    "X-Android-Package": `${this.APP_PACKAGE}`,
                    "X-Android-Cert": `${this.APP_CERT_SHA1}`,
                    "x-goog-api-key": `${this.GOOGLE_API_KEY}`,
                    Authorization: `${this.AUTH_VERSION} ${refreshToken}`
                },
                responseType: "json",
                http2: false,
                throwHttpErrors: false,
                retry: {
                    limit: 3,
                    methods: ["POST"]
                },
                hooks: {
                    beforeError: [
                        (error: any) => {
                            const { response, options } = error;
                            const statusCode = response?.statusCode || 0;
                            const { method, url, prefixUrl } = options;
                            const shortUrl = this.getShortUrl(new URL(url), prefixUrl);
                            const body = response?.body ? response.body : error.message;
                            if (response?.body) {
                                error.name = "RefreshAuthTokenError";
                                error.message = `${statusCode} ${method} ${shortUrl}\n${body}`;
                            }
                            return error;
                        }
                    ]
                }
            });
            if (response.statusCode == 200) {
                const result = response.body;
                return {
                    ...result,
                    authToken: {
                        ...result.authToken,
                        expiresAt: this.buildExpiresAt(result.authToken.expiresIn),
                    },
                };
            }
            else {
                logger.error("Refresh Auth Token - Status return code not 200", { status: response.statusCode, statusText: response.statusMessage, data: response.body });
                throw new Error(`Auth token refresh failed with status code ${response.statusCode}`);
            }
        }
        catch (err: any) {
            logger.error("Refresh Auth Token - Generic Error", { error: err, fid: fid });
            throw new Error(`Auth token refresh failed: ${err.message}`);
        }
    }

    async createPushCredentials(): Promise<Credentials> {
        const generatedFid = generateFid();
        return await this.registerFid(generatedFid)
            .then(async (registerFidResponse) => {
            const checkinResponse = await this.executeCheckin();
            return {
                fidResponse: registerFidResponse,
                checkinResponse: checkinResponse
            };
        }).then(async (result) => {
            const registerGcmResponse = await this.registerGcm(result.fidResponse, result.checkinResponse);
            return {
                ...result,
                gcmResponse: registerGcmResponse,
            };
        }).catch((err) => {
            logger.error("Create Push Credentials - Error", { error: err });
            throw err;
        });
    }

    async renewPushCredentials(credentials: Credentials): Promise<Credentials> {
        return await this.refreshAuthToken(credentials.fidResponse.fid, credentials.fidResponse.refreshToken)
            .then(async (response) => {
            credentials.fidResponse.authToken = response;
            return await this.executeCheckin();
        })
            .then(async (response) => {
            const registerGcmResponse = await this.registerGcm(credentials.fidResponse, response);
            return {
                fidResponse: credentials.fidResponse,
                checkinResponse: response,
                gcmResponse: registerGcmResponse,
            };
        })
            .catch(() => {
            return this.createPushCredentials();
        });
    }

    async loginPushCredentials(credentials: Credentials): Promise<Credentials> {
        return await this.executeCheckin()
            .then(async (response) => {
            const registerGcmResponse = await this.registerGcm(credentials.fidResponse, response);
            return {
                fidResponse: credentials.fidResponse,
                checkinResponse: response,
                gcmResponse: registerGcmResponse,
            };
        })
            .catch(() => {
            return this.createPushCredentials();
        });
    }

    async executeCheckin(): Promise<CheckinResponse> {
        const url = "https://android.clients.google.com/checkin";
        try {
            const buffer = await buildCheckinRequest();
            const response = await this.got(url, {
                method: "post",
                body: Buffer.from(buffer),
                headers: {
                    "Content-Type": "application/x-protobuf",
                },
                responseType: "buffer",
                http2: false,
                throwHttpErrors: false,
                retry: {
                    limit: 3,
                    methods: ["POST"]
                },
                hooks: {
                    beforeError: [
                        (error: any) => {
                            const { response, options } = error;
                            const statusCode = response?.statusCode || 0;
                            const { method, url, prefixUrl } = options;
                            const shortUrl = this.getShortUrl(new URL(url), prefixUrl);
                            const body = response?.body ? response.body : error.message;
                            if (response?.body) {
                                error.name = "ExecuteCheckInError";
                                error.message = `${statusCode} ${method} ${shortUrl}\n${body}`;
                            }
                            return error;
                        }
                    ]
                }
            });
            if (response.statusCode == 200) {
                return await parseCheckinResponse(response.body);
            }
            else {
                logger.error("Check in - Status return code not 200", { status: response.statusCode, statusText: response.statusMessage, data: response.body });
                throw new Error(`Google checkin failed with status code ${response.statusCode}`);
            }
        }
        catch (err) {
            logger.error("Check in - Generic Error", { error: err });
            throw err;
        }
    }

    async registerGcm(fidInstallationResponse: FidInstallationResponse, checkinResponse: CheckinResponse): Promise<GcmRegisterResponse> {
        const url = "https://android.clients.google.com/c2dm/register3";
        const androidId = checkinResponse.androidId;
        const fid = fidInstallationResponse.fid;
        const securityToken = checkinResponse.securityToken;
        const retry = 5;
        try {
            for (let retry_count = 1; retry_count <= retry; retry_count++) {
                logger.debug(`Register GCM - Attempt ${retry_count} of ${retry}`, { androidId: androidId, fid: fid, securityToken: securityToken });
                const response = await this.got(url, {
                    method: "post",
                    body: qs.stringify({
                        "X-subtype": `${this.APP_SENDER_ID}`,
                        sender: `${this.APP_SENDER_ID}`,
                        "X-app_ver": "741",
                        "X-osv": "25",
                        "X-cliv": "fiid-20.2.0",
                        "X-gmsv": "201216023",
                        "X-appid": `${fid}`,
                        "X-scope": "*",
                        "X-Goog-Firebase-Installations-Auth": `${fidInstallationResponse.authToken.token}`,
                        "X-gmp_app_id": `${this.APP_ID}`,
                        "X-Firebase-Client": "fire-abt/17.1.1+fire-installations/16.3.1+fire-android/+fire-analytics/17.4.2+fire-iid/20.2.0+fire-rc/17.0.0+fire-fcm/20.2.0+fire-cls/17.0.0+fire-cls-ndk/17.0.0+fire-core/19.3.0",
                        "X-firebase-app-name-hash": "R1dAH9Ui7M-ynoznwBdw01tLxhI",
                        "X-Firebase-Client-Log-Type": "1",
                        "X-app_ver_name": "v2.2.2_741",
                        app: `${this.APP_PACKAGE}`,
                        device: `${androidId}`,
                        app_ver: "741",
                        info: "g3EMJXXElLwaQEb1aBJ6XhxiHjPTUxc",
                        gcm_ver: "201216023",
                        plat: "0",
                        cert: `${this.APP_CERT_SHA1}`,
                        target_ver: "28",
                    }),
                    headers: {
                        Authorization: `AidLogin ${androidId}:${securityToken}`,
                        app: `${this.APP_PACKAGE}`,
                        gcm_ver: "201216023",
                        "User-Agent": "Android-GCM/1.5",
                        "content-type": "application/x-www-form-urlencoded",
                    },
                    http2: false,
                    throwHttpErrors: false,
                    retry: {
                        limit: 3,
                        methods: ["POST"]
                    },
                    hooks: {
                        beforeError: [
                            (error: any) => {
                                const { response, options } = error;
                                const statusCode = response?.statusCode || 0;
                                const { method, url, prefixUrl } = options;
                                const shortUrl = (typeof url === "string" ? url : typeof prefixUrl === "string" ? prefixUrl : prefixUrl.toString());
                                const body = response?.body ? response.body : error.message;
                                if (response?.body) {
                                    error.name = "RegisterGcmError";
                                    error.message = `${statusCode} ${method} ${shortUrl}\n${body}`;
                                }
                                return error;
                            }
                        ]
                    }
                });
                if (response.statusCode == 200) {
                    const result = response.body.split("=");
                    if (result[0] == "Error") {
                        logger.debug("GCM register error, retry...", { retry: retry, retryCount: retry_count, response: response.body });
                        if (retry_count == retry)
                            throw new Error(`Google register to GCM failed with error: ${result[1]}`);
                    }
                    else {
                        return {
                            token: result[1]
                        };
                    }
                }
                else {
                    logger.error("Register GCM - Status return code not 200", { status: response.statusCode, statusText: response.statusMessage, data: response.body });
                    throw new Error(`Google register to GCM failed with status code ${response.statusCode}`);
                }
                await sleep(retry_count * 1000);
            }
            throw new Error("Max GCM registration retries reached");
        }
        catch (err) {
            logger.error("Register GCM - Generic Error", { error: err, androidId: androidId, fid: fid });
            throw err;
        }
    }

    private _normalizePushMessage(message: RawPushMessage): PushMessage {
        // Add any normalization logic here if needed
        return {
            name: message.payload?.notification?.title || "No Title",
            event_time: Date.now(),
            station_sn: message.payload?.data?.station_sn || "Unknown",
            device_sn: message.payload?.data?.device_sn || "Unknown",
            type: Number(message.payload?.data?.event_type) || 0,
            title: message.payload?.notification?.title,
            content: message.payload?.notification?.body,
            push_time: message.payload?.data?.create_time ? Number(message.payload.data.create_time) : undefined,
            channel: message.payload?.data?.channel ? Number(message.payload.data.channel) : undefined,
            cipher: message.payload?.data?.cipher ? Number(message.payload.data.cipher) : undefined,
            event_session: message.payload?.data?.event_session,
            event_type: message.payload?.data?.event_type ? Number(message.payload.data.event_type) : undefined,
            file_path: message.payload?.data?.file_path,
            // Add other fields as necessary
        }
    }

    onMessage(message: RawPushMessage) {
        logger.debug("Raw push message received", { message: message });
        this.emit("raw message", message);
        const normalizedMessage = this._normalizePushMessage(message);
        logger.debug("Normalized push message received", { message: normalizedMessage });
        this.emit("message", normalizedMessage);
    }
    getCurrentPushRetryDelay() {
        const delay = this.retryDelay == 0 ? 5000 : this.retryDelay;
        if (this.retryDelay < 60000)
            this.retryDelay += 10000;
        if (this.retryDelay >= 60000 && this.retryDelay < 600000)
            this.retryDelay += 60000;
        return delay;
    }
    setCredentials(credentials: Credentials): void {
        this.credentials = credentials;
    }
    getCredentials(): Credentials | undefined {
        return this.credentials;
    }
    setPersistentIds(persistentIds: string[]): void {
        this.persistentIds = persistentIds;
    }
    getPersistentIds(): string[] | undefined {
        return this.persistentIds;
    }
    async _open(renew = false, forceNew = false) {
        if (forceNew || !this.credentials || Object.keys(this.credentials).length === 0 || (this.credentials && this.credentials.fidResponse && new Date().getTime() >= this.credentials.fidResponse.authToken.expiresAt)) {
            logger.debug(`Create new push credentials...`, { credentials: this.credentials, renew: renew });
            this.credentials = await this.createPushCredentials().catch(err => {
                const error = err instanceof Error ? err.message : String(err);
                logger.error("Push credentials creation Error", { error, credentials: this.credentials, renew: renew });
                return undefined;
            });
        }
        else if (this.credentials && renew) {
            logger.debug(`Renew push credentials...`, { credentials: this.credentials, renew: renew });
            this.credentials = await this.renewPushCredentials(this.credentials).catch(err => {
                const error = err instanceof Error ? err.message : String(err);
                logger.error("Push credentials renew Error", { error, credentials: this.credentials, renew: renew });
                return undefined;
            });
        }
        else {
            logger.debug(`Login with previous push credentials...`, { credentials: this.credentials });
            this.credentials = await this.loginPushCredentials(this.credentials).catch(err => {
                const error = err instanceof Error ? err.message : String(err);
                logger.error("Push credentials login Error", { error, credentials: this.credentials, renew: renew });
                return undefined;
            });
        }
        if (this.credentials) {
            this.clearCredentialsTimeout();
            this.credentialsTimeout = setTimeout(async () => {
                logger.info("Push notification token is expiring, renew it.");
                await this._open(true);
            }, this.credentials.fidResponse.authToken.expiresAt - new Date().getTime() - 60000);
            if (this.pushClient) {
                this.pushClient.removeAllListeners();
            }
            logger.debug('Init PushClient with credentials', { credentials: this.credentials });

            // this.pushClient = await client_1.PushClient.init({
            //     androidId: this.credentials.checkinResponse.androidId,
            //     securityToken: this.credentials.checkinResponse.securityToken,
            // });
            // if (this.persistentIds)
            //     this.pushClient.setPersistentIds(this.persistentIds);
            // const token = this.credentials.gcmResponse.token;
            // this.pushClient.on("connect", () => {
            //     this.emit("connect", token);
            //     this.connected = true;
            //     this.connecting = false;
            // });
            // this.pushClient.on("close", () => {
            //     this.emit("close");
            //     this.connected = false;
            //     this.connecting = false;
            // });
            // this.pushClient.on("message", (msg) => this.onMessage(msg));
            // this.pushClient.connect();
        }
        else {
            this.emit("close");
            this.connected = false;
            this.connecting = false;
            logger.error("Push notifications are disabled, because the registration failed!", { credentials: this.credentials, renew: renew });
        }
    }
    async open() {
        if (!this.connecting && !this.connected) {
            this.connecting = true;
            await this._open(false, true).catch((err) => {
                const error = err instanceof Error ? err.message : String(err);
                logger.error(`Got exception trying to initialize push notifications`, { error, credentials: this.credentials });
            });
            if (!this.credentials) {
                this.clearRetryTimeout();
                const delay = this.getCurrentPushRetryDelay();
                logger.info(`Retry to register/login for push notification in ${delay / 1000} seconds...`);
                this.retryTimeout = setTimeout(async () => {
                    logger.info(`Retry to register/login for push notification`);
                    await this.open();
                }, delay);
            }
            else {
                this.resetRetryTimeout();
                this.emit("credential", this.credentials);
            }
        }
        return this.credentials;
    }
    close() {
        this.resetRetryTimeout();
        this.clearCredentialsTimeout();
        this.pushClient?.close();
    }
    clearCredentialsTimeout() {
        if (this.credentialsTimeout) {
            clearTimeout(this.credentialsTimeout);
            this.credentialsTimeout = undefined;
        }
    }
    clearRetryTimeout() {
        if (this.retryTimeout) {
            clearTimeout(this.retryTimeout);
            this.retryTimeout = undefined;
        }
    }
    resetRetryTimeout() {
        this.clearRetryTimeout();
        this.retryDelay = 0;
    }
    isConnected() {
        return this.connected;
    }

}
