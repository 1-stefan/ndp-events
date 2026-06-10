# Interactive Map

Open [index.html](index.html) in your browser to view the interactive homepage with the embedded map.

- Leaflet is used via CDN.
- Edit `app.js` to change points or add new GeoJSON data.
- Admin account: on first run you'll be prompted to create an admin username and password. Passwords are hashed and stored in `localStorage` (client-side only).
- When signed in as admin you can add, edit, and delete points. Changes are saved to browser `localStorage`.

Quick open on Windows (from project folder):

```bash
start index.html
```

Run with Node.js backend (serve frontend + API):

```bash
cd C:\Users\stefa\Downloads\NDP_map
npm install
npm start
# then open http://localhost:3000 in your browser
```

Notes:
- The backend stores users and points in `data/users.json` and `data/points.json`.
- On first run you can create an admin account through the UI; the server will reject creating a second admin.
- This backend is a simple demo and not hardened for production. Use proper secrets and TLS for production.
