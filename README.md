# Google Services Utilities

[![npm version](https://img.shields.io/npm/v/@sirquy/android-pushes-token.svg)](https://www.npmjs.com/package/@sirquy/android-pushes-token)
[![License: ISC](https://img.shields.io/badge/License-ISC-blue.svg)](https://opensource.org/licenses/ISC)

A TypeScript library for interacting with Google Services, specifically designed for Firebase Cloud Messaging (FCM) push notifications on Android devices.

## 🚀 Features

- **FCM Integration**: Full support for Firebase Cloud Messaging registration and token management
- **Push Notification Handling**: Real-time push notification reception and parsing
- **GCM Registration**: Automated Google Cloud Messaging client registration
- **Persistent Connection**: Maintains stable connection with retry mechanisms
- **Type-Safe**: Built with TypeScript for enhanced developer experience
- **Event-Driven**: Event emitter pattern for handling notifications and connection states

## 📦 Installation

### From GitHub Package Registry

```bash
npm install @sirquy/android-pushes-token
```

### From Source

```bash
git clone https://github.com/sirquy/android-pushes-token.git
cd android-pushes-token
npm install
npm run build
```

## 🔧 Usage

### Basic Setup

```typescript
import { PushNotificationService } from '@sirquy/android-pushes-token';

// Initialize the service
const pushService = await new PushNotificationService().initialize()

// Listen for notifications
pushService.on('credential', (message) => {
  console.log('Received notification:', message);
});

// Listen for connection events
pushService.on('connect', () => {
  console.log('Connected to FCM');
});

pushService.on('close', () => {
  console.log('Disconnected from FCM');
});

// Start the service
await pushService.open();
```

### Advanced Configuration

```typescript
import { PushNotificationService, Credentials } from '@sirquy/android-pushes-token';

const pushService = await new PushNotificationService().initialize()

// Custom credentials (optional)
const credentials: Credentials = {
  gcm: {
    androidId: 'your-android-id',
    securityToken: 'your-security-token'
  },
  fcm: {
    token: 'your-fcm-token',
    pushSet: 'your-push-set'
  }
};

// Initialize with credentials
pushService.credentials = credentials;

// Handle errors
pushService.on('error', (error) => {
  console.error('Push service error:', error);
});

// Handle token updates
pushService.on('credential', (token) => {
  console.log('FCM Token updated:', token);
});

await pushService.connect();
```

## 📚 API Reference

### PushNotificationService

#### Methods

- `connect()`: Establishes connection to FCM services
- `close()`: Closes the connection
- `getCredentials()`: Returns current credentials

#### Events

- `notification`: Fired when a push notification is received
- `connected`: Fired when successfully connected to FCM
- `disconnected`: Fired when disconnected from FCM
- `error`: Fired when an error occurs
- `token`: Fired when FCM token is updated or refreshed

### Interfaces

#### Credentials
```typescript
interface Credentials {
  gcm: {
    androidId: string;
    securityToken: string;
  };
  fcm: {
    token: string;
    pushSet: string;
  };
}
```

#### PushMessage
```typescript
interface PushMessage {
  from: string;
  priority: string;
  notification?: {
    title: string;
    body: string;
    icon?: string;
    sound?: string;
  };
  data?: Record<string, any>;
}
```

## 🏗️ Project Structure

```
android-pushes-token/
├── src/
│   ├── index.ts              # Main service class
│   ├── interfaces/
│   │   └── index.ts          # TypeScript interfaces
│   ├── proto/                # Protocol buffer definitions
│   └── utils/
│       ├── checkin.ts        # GCM checkin utilities
│       └── logger.ts         # Logging utilities
├── dist/                     # Compiled output
├── package.json
├── tsconfig.json
└── README.md
```

## 🛠️ Development

### Prerequisites

- Node.js >= 14
- npm or yarn
- TypeScript knowledge

### Build

```bash
# Build the project
npm run build

# Watch mode for development
npm run build:watch
```

### Testing

```bash
npm test
```

## 🔐 Configuration

The library is pre-configured for Telegram Messenger's Firebase project. You can customize the following properties:

- `APP_PACKAGE`: Android package name
- `APP_ID`: Firebase app ID
- `APP_SENDER_ID`: FCM sender ID
- `APP_CERT_SHA1`: App certificate SHA-1
- `FCM_PROJECT_ID`: Firebase project ID
- `GOOGLE_API_KEY`: Google API key

## 📝 License

ISC © [Andy Nguyenn](https://github.com/sirquy)

## 🤝 Contributing

Contributions, issues, and feature requests are welcome!

1. Fork the repository
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add some amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📧 Contact

Andy Nguyenn - j22487069@icloud.com

Project Link: [https://github.com/sirquy/android-pushes-token](https://github.com/sirquy/android-pushes-token)

## ⚠️ Disclaimer

This library is designed for educational and development purposes. Ensure you comply with Google's Terms of Service and Firebase policies when using this in production.

## 🔗 Related Projects

- [Firebase Admin SDK](https://github.com/firebase/firebase-admin-node)
- [FCM Node](https://github.com/jlcvp/fcm-node)

---

Made with ❤️ by [sirquy](https://github.com/sirquy)
