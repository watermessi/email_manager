# Railway deployment guide

This project can run as one Railway web service for the React client and Express API, plus a private Railway MySQL service. Uploaded files are stored on a Railway Volume mounted into the web service. MySQL and attachment files each need their own persistent storage.

## What persistent storage means here

The app records attachment names and metadata in MySQL, while the file contents live under `server/uploads` during local development. A hosted container's ordinary filesystem can be replaced during a restart or deploy. Mounting a volume at `/app/server/uploads` keeps those file contents between deploys. The MySQL service needs its own volume at `/var/lib/mysql` so its database files persist too.

This is a single web-service instance and is a good first deployment for a small internal team. Railway volumes are attached to one service and cannot be used with replicas; scale-out would need a shared object store and an application storage adapter.

## Create the Railway services

1. Create a Railway project and add its MySQL service. Keep the database private to the project.
2. Add an empty web service. Set its root directory to `/`.
3. Set the web service build command to:

   ```sh
   npm ci --prefix server && npm ci --prefix client && npm run build --prefix client
   ```

4. Set its start command to:

   ```sh
   node server/src/index.js
   ```

5. Set the health check path to `/api/health` and generate a Railway domain for the web service.
6. Attach a volume to the web service at `/app/server/uploads` for attachments. Attach a volume to MySQL at `/var/lib/mysql` if the MySQL template did not create one already.
7. Configure daily volume backups for both the MySQL volume and the upload volume.

This workspace does not have a Git remote, so upload it from this folder with the Railway CLI:

```sh
npm install -g @railway/cli
railway login
railway link
railway up
```

During `railway link`, choose the project, environment, and empty web service created above. Railway's CLI uploads the local source while respecting `.gitignore`; the ignored `.env` files and local `server/uploads` contents are not part of the deployment. [Railway CLI setup and upload](https://docs.railway.com/cli) has the current login and deployment commands.

## Configure the web service variables

Use the Railway MySQL service's private variable references:

```env
NODE_ENV=production
DB_HOST=${{MySQL.MYSQLHOST}}
DB_PORT=${{MySQL.MYSQLPORT}}
DB_USER=${{MySQL.MYSQLUSER}}
DB_PASSWORD=${{MySQL.MYSQLPASSWORD}}
DB_NAME=${{MySQL.MYSQLDATABASE}}
JWT_SECRET=<generate-a-new-random-secret>
JWT_EXPIRES_IN=12h
CLIENT_ORIGIN=https://<your-railway-domain>
UPLOAD_DIR=/app/server/uploads
MAX_UPLOAD_MB=10
```

Generate `JWT_SECRET` privately, for example with `openssl rand -base64 48`, and enter it in Railway's variable settings. Do not add production secrets to this repository. The production client defaults to the same-origin `/api` path, so a separate `VITE_API_URL` is not required.

## Initialize the production database and admin

The Railway browser Console shell may not include `node` or `npm` on its PATH. From the Staff Mail service's **Console** tab, run the setup helper with the script name:

```sh
/proc/1/exe /app/server/src/scripts/runWithServiceEnv.js initSchema.js
```

This runs the schema initializer with the running service's environment, so it can reach the private MySQL service. The schema initializer is safe to rerun.

To create the first administrator:

1. Add `ADMIN_NAME`, `ADMIN_EMAIL`, and a temporary `ADMIN_PASSWORD` of at least 10 characters to the Staff Mail service variables, then deploy the variable change.
2. In the Staff Mail service's **Console** tab, run:

   ```sh
   /proc/1/exe /app/server/src/scripts/runWithServiceEnv.js seedAdmin.js
   ```

3. Remove `ADMIN_PASSWORD` from the service variables and deploy that change. The password is only needed for the one-time seed command; users sign in with their saved account password.

Keep the temporary password private and change it after the first sign-in if you plan to keep using that account.

The database starts clean; this does not copy local test messages or local accounts. Add staff accounts from the Admin dashboard after signing in.

## Cost and limits

Railway currently lists Hobby at a $5/month minimum with $5 of included usage; resource usage above that is billed extra. App instances still use CPU and memory while idle, so $5 is a minimum, not a guaranteed total. Check Railway's usage page and set a spending limit before leaving the system running. Hobby volumes are limited to 5 GB each by default. [Railway pricing and billing](https://railway.com/pricing) explains the current plan and usage charges.

Railway volume backups can be scheduled daily (six days retained), weekly (27 days), or monthly (89 days). Enable them for both volumes, and periodically verify that a backup can be restored. [Railway MySQL](https://docs.railway.com/databases/mysql) and [Railway volume backups](https://docs.railway.com/volumes/backups) describe the current database and backup options.

This setup does not enable outgoing mail to Gmail or other external mail providers; messages remain inside Staff Mail accounts.
