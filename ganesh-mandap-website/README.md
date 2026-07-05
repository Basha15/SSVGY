# Ganesh Mandap Website

A complete devotional Ganesh Mandap event website with a Node.js backend, SQLite database, real mandap gallery photos, event-style public page, members/leaders, announcements, location, and responsive frontend.

## Run

```powershell
cd ganesh-mandap-website
npm.cmd start
```

Open:

- Website: `http://localhost:3000`

## Notes

- The app uses Node's built-in SQLite module, so no package installation is required.
- Gallery photos are stored in `public/assets/gallery`.
- Uploaded photos, if you add an admin surface later, should go in `public/uploads`.
- Database is stored at `data/mandap.sqlite`.
- Browsers often block autoplay audio until the visitor taps once. The play/pause button is always visible.
