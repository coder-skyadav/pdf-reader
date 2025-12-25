----------------------------------------------------
FILE: README.md
----------------------------------------------------
SKY Book Reader (Hostinger Node.js)
----------------------------------

1) Create a new GitHub repo and add these files.

2) In Hostinger → Node.js Web App → Connect GitHub repo.

3) Set Environment Variables (Hostinger panel):
   APP_USERNAME=your_username
   APP_PASSWORD=your_password
   (Optional later) GEMINI_API_KEY=...

4) Build/Run:
   Hostinger will run `npm install` then `npm start`

5) Open the domain URL.

Notes:
- PDFs are stored in /data/library (folder-based).
- On some Hostinger plans, filesystem persists; on redeploy it may reset.
  If you want permanent storage + history later, we can add MySQL.
