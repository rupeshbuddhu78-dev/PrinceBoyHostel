# Prince Boy Hostel: hostel management website

Branches, students, a registration link with Aadhaar upload, fee plans and monthly fees. Node.js and MongoDB.

## Settings (environment variables)
| Name | Value |
|---|---|
| `MONGODB_URI` | Connection string from MongoDB Atlas (required) |
| `MONGODB_PASSWORD` | Optional. Replaces `YOUR_PASSWORD` in `MONGODB_URI`; type it as it is, special characters included |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Where uploaded documents are stored. Without them documents are kept in MongoDB |
| `DB_NAME` | Database name, default `princeboyhostel` |
| `TRUST_PROXY` | Set to `1` behind a proxy other than Render |

Never write the connection string in the code or in this repository.

## Deploy on Render
1. New > Web Service, and pick this repository.
2. Build command `npm install`, start command `npm start`.
3. Under Environment, add `MONGODB_URI`.
4. In MongoDB Atlas > Network Access, allow Render's outbound IP addresses (shown under Connect on the service page).
5. Open the website and create the admin account at once: the first visitor can create it.

## Run on your computer
Install Node.js 22, copy `.env.example` to `.env`, fill in `MONGODB_URI`, then run `npm install` and `npm start`. Open http://localhost:3000.

## Good to know
- Each branch has a number of single, double and triple rooms, and of any room type the admin adds (Branches > Room types). Every student who is staying takes one bed of their room type; a full type cannot be picked. A new form takes no bed until the student is admitted.
- To change the admin password, open Settings > Change password. The old password is needed.
- Documents are uploaded to Cloudinary as `authenticated` files and only their address is saved in MongoDB. That address is never sent to a browser: the website shows a file only after login.
- Under Settings > Documents to upload, the admin can add more documents by name.
- The fee is added automatically every month. A changed fee applies from the current month; months with a payment do not change.
