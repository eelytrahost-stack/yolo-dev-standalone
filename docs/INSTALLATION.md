# YOLO DEV Standalone Edition

## Requirements

- Debian or Ubuntu
- Node.js 22.13 or newer
- Own domain and HTTPS reverse proxy
- Proxmox VE for virtualization management

## Start the licensing backend

    node server.js

Default address: 127.0.0.1:3930/dev

## Create administrator

    node server.js --mkadmin admin@example.com

Replace the example email with your own address.
Store the generated password securely.

## Panel configuration

Create a licence using your administration dashboard.
Configure your own licensing URL and public key.

See panel/.env.example for configuration variables.
Use separate DATA_DIR paths for backend and panel.

Load the panel environment before running:

    node --env-file=panel/.env panel/server.js --setup
    node panel/server.js

Ensure both commands use the same panel data directory.

## Security

Every installation generates independent cryptographic keys.
Production databases and credentials are not included.
Never publish your data directory or environment files.

## Release limitations

- Automatic uninstallation is disabled.
- System-wide installer requires additional testing.
- Manual panel configuration has passed integration tests.
- Proxmox operations require separate testing.
- Example domains must be replaced with your own domains.
- A complete security audit has not been performed.
