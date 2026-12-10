# Staff Mail

A small, private email workspace for an organization. Administrators manage staff accounts and departments; staff use the mailbox to send and organize internal messages.

## Stack

- **Client:** React 18, Vite, Tailwind CSS
- **API:** Node.js, Express
- **Database:** MySQL 8+
- **Authentication:** JWT sessions and bcrypt password hashes

## Project layout

```text
client/                 React application
  src/App.jsx            Mail, compose, contact, profile, and admin screens
  src/styles.css         Responsive app styling and Tailwind base
server/                 Express API
  database/schema.sql    Database and table definitions
  src/routes/            Authentication, mail, and organization routes
  src/middleware/        JWT role checks and private uploads
  src/scripts/seedAdmin.js  First administrator setup
```

## Requirements

- Node.js 18 or newer and npm
- MySQL 8 or newer

## Setup

1. Create the database and tables:

   ```sh
   mysql -u root -p < server/database/schema.sql
   ```

2. Configure the API. Copy `server/.env.example` to `server/.env`, then set the MySQL connection details and a long, random `JWT_SECRET`. For example:

   ```env
   PORT=4000
   CLIENT_ORIGIN=http://localhost:5173
   JWT_SECRET=use-a-long-random-value-here
   JWT_EXPIRES_IN=12h
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=your-mysql-password
   DB_NAME=staff_mail
   UPLOAD_DIR=./uploads
   MAX_UPLOAD_MB=10
   ```

3. Create the first administrator. Add these values to `server/.env` temporarily or keep them there for your local environment:

   ```env
   ADMIN_NAME=Workspace Admin
   ADMIN_EMAIL=admin@example.com
   ADMIN_PASSWORD=choose-a-password-with-10-or-more-characters
   ```

   Install the server dependencies and create the account:

   ```sh
   npm install --prefix server
   npm run seed:admin --prefix server
   ```

   The seed command creates only the administrator account; it does not create a public signup route.

4. Install the client and root development dependencies:

   ```sh
   npm install
   npm install --prefix client
   ```

5. Start the API and client together:

   ```sh
   npm run dev
   ```

   Open [http://localhost:5173](http://localhost:5173). The API runs at [http://localhost:4000](http://localhost:4000). In `client/.env`, set `VITE_API_URL=http://localhost:4000/api`; optionally set `VITE_SUPPORT_EMAIL` so the sign-in help link opens an email to your administrator.

For a production client bundle, run `npm run build`. Serve `client/dist` from your web server and set `CLIENT_ORIGIN` and `VITE_API_URL` to the deployed origins.

For a guided Railway setup with MySQL and persistent attachment storage, see [DEPLOYMENT.md](DEPLOYMENT.md).

## Mail behavior

- Messages live once in `emails`; `email_recipients` stores each staff member's folder and independent read, star, and trash state.
- Messages sent to a department or to everyone are expanded to active staff accounts at send time.
- Drafts retain their To, CC, department, and company-wide selections.
- Deleting a message moves only the current user's copy to Trash. It can be restored or permanently removed from that mailbox.
- Attachments are stored under `server/uploads` (or `UPLOAD_DIR`) with private random filenames. Downloads require a valid session and access to the message.
- The admin dashboard's active-user count measures accounts active in the last 30 days.

## Main API routes

All routes except login and health require `Authorization: Bearer <token>`. Admin routes also require the `admin` role.

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Sign in |
| `GET` | `/api/auth/me` | Get the current account |
| `PATCH` | `/api/auth/profile` | Edit profile details |
| `POST` | `/api/auth/change-password` | Change password |
| `GET` | `/api/emails?folder=inbox&q=` | List/search a folder and get unread count |
| `GET` | `/api/emails/:id` | Read a message |
| `POST` | `/api/emails` | Send a message or save a draft (`saveAs=draft`) |
| `PUT` | `/api/emails/:id/draft` | Update a draft |
| `POST` | `/api/emails/:id/send` | Send a saved draft |
| `PATCH` | `/api/emails/:id/flags` | Mark read/unread or star/unstar |
| `DELETE` | `/api/emails/:id` | Move a message to Trash |
| `POST` | `/api/emails/:id/restore` | Restore a message from Trash |
| `DELETE` | `/api/emails/:id/permanent` | Permanently remove your Trash copy |
| `POST` | `/api/emails/:id/reply` | Create a reply draft |
| `POST` | `/api/emails/:id/forward` | Create a forward draft |
| `GET` | `/api/contacts` | List active staff |
| `GET` | `/api/departments` | List departments |
| `GET` | `/api/admin/stats` | Admin system totals |
| `GET/POST` | `/api/admin/users` | List or create staff accounts |
| `DELETE` | `/api/admin/users/:id` | Deactivate a staff account |
| `POST` | `/api/admin/departments` | Create a department |
| `DELETE` | `/api/admin/departments/:id` | Delete a department |

## Notes

- This is an internal mail application, not an SMTP gateway. Recipients must be active accounts in the same organization.
- The initial schema is intended for a fresh local database. Back up production data before changing schema or account records.
- Keep `.env` files and uploaded files out of source control. The repository ignores both.
