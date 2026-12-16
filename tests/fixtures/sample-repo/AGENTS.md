# Agent instructions

Use npm to install dependencies and run scripts.

Run `npm run build` before submitting a pull request.
Run `npm run lint` to verify code style.
Tests are executed with `npm test`.

Source code lives in the `src/` directory.
Application configuration is stored in `config/app.json`.
Deployment manifests live in `deploy/k8s.yaml`.
Environment variables are loaded from `.env.production`.

Requires Node.js 22.
Use tabs for indentation.
This project is built with Next.js.
The project uses Vue for the admin interface.
