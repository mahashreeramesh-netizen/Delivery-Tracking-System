<<<<<<< HEAD
# TrackPro – Delivery Tracking System

TrackPro is a delivery tracking web app built with **HTML5, CSS3 and vanilla JavaScript**. Customers and staff can book a delivery between two real locations, follow the courier on a live map, see every status change on a timeline, and manage packages, couriers and routes from one dashboard. There is no backend and no database: all data lives in JavaScript arrays and is saved in the browser with `localStorage`.

| | |
|---|---|
| **Task ID** | WD-LOG-004 |
| **Student code** | DAS-LOG-004 |
| **Domain** | Delivery Tracking (Logistics & Courier) |
| **Company** | Data Alcott Systems |
| **Internship** | Free Web Development Internship Online |
| **Task link** | https://www.freeinternships.in/blog/ |
| **Live website** |https://mahashreeramesh-netizen.github.io/Delivery-Tracking-System/|
| **Demo video (YouTube)** | _add your YouTube link here_ |
| **Database** | Not required (JavaScript + localStorage) |

---

## Objective

Build a professional, reliable and fast delivery tracking system where a package can be created, dispatched and tracked in real time, with status updates (Pending → In Transit → Out for Delivery → Delivered / Failed), a step-by-step delivery timeline, simulated notifications and delivery reports.

## Features

### Core features (from the task brief)
- **Dashboard** – package totals by status, live fleet map, deliveries in the last 7 days (bar chart), status breakdown (donut chart), recent updates and recent packages.
- **Track Package** – search by tracking number; shows the status stepper, live map with the courier moving along the route, distance left, live ETA, courier details and the full timeline.
- **Package Management (CRUD)** – list, search, filter by status, sort, edit, delete, quick status update and dispatch.
- **Delivery Routes** – create / edit / delete routes by picking stops in order, assign a courier, see every route drawn on a map.
- **Courier Management** – add / edit / delete couriers, assign pending packages, see each courier's live location on a map.
- **Delivery Timeline** – step-by-step progress with date, time and location for any package; add manual updates.
- **Notifications (simulated)** – automatic notifications on every status change, bell menu with unread badge, filters, mark as read, send a simulated SMS / email / push to a customer.
- **Reports** – success rate, on-time rate, average delivery time, packages by status and by destination, courier performance table, date range filter.
- **Login / Register / Logout** – two kinds of account:
  - **Admin** sees and manages everything (dashboard, packages, routes, couriers, timeline, reports).
  - **Customer** sees a **My Deliveries** page with only the deliveries booked with their account, live progress for each, their own notifications, and reviews for their own delivered parcels. Customers can book deliveries and track only their own tracking numbers.
  - Anyone can register a customer account. Passwords are hashed with PBKDF2 (Web Crypto API) and stored in `localStorage`. Admins can link any package to a customer email so it shows up in that customer's account.

### Live tracking
- **Book Delivery** page: type a pickup and drop address (OpenStreetMap Nominatim search), use your current GPS location, or click on the map.
- The real road route is fetched from the free **OSRM** routing service and drawn on a **Leaflet + OpenStreetMap** map with distance, drive time and estimated delivery date.
- After dispatch the courier marker moves along the road route every second. Milestones happen automatically:
  - passing a town → timeline entry "Passed through …"
  - 90% of the route → **Out for Delivery**
  - 100% → **Delivered** (with a notification)
- **Share my GPS as courier**: on the Track page you can let a phone's real GPS drive the courier marker instead of the simulation (open the site on your phone over HTTPS, e.g. GitHub Pages).
- Deliveries keep moving while the app is closed: positions are calculated from time, so reopening the app shows where the courier is now.
- If the map services are offline the app still works: it falls back to a built-in list of 45 Indian cities, straight-line routes and an offline outline map of India.

> Demo speed: deliveries move faster than real life (120 km per on-screen minute) so you can watch a full trip. The real-world drive time is shown next to it. Change `LIVE_SETTINGS` in `js/data.js` to adjust.

### Bonus features
- Live map integration and delivery route visualisation (Leaflet + OpenStreetMap)
- Estimated delivery time (date + live ETA + real drive time)
- Delivery analytics (Reports page)
- Export reports as **CSV** and **PDF** (print → "Save as PDF")
- Customer feedback with star ratings
- Dark mode toggle (remembered)
- Smooth animations: page and card entrances, counting stats, growing charts, button ripples, gliding map vehicles, bell ring on new alerts (turned off automatically if the device asks for reduced motion)
- Fully responsive with a hamburger menu on mobile

## Technologies

| Technology | Used for |
|---|---|
| HTML5 | Page structure, semantic sections, forms |
| CSS3 | Layout (Grid / Flexbox), theme variables, dark mode, animations, media queries, print styles |
| JavaScript (ES6+) | Routing, CRUD, live tracking engine, charts, notifications, localStorage |
| [Leaflet 1.9.4](https://leafletjs.com/) | Interactive map |
| OpenStreetMap / Nominatim / OSRM | Map tiles, address search, road routes (free, no API key) |
| Font Awesome 6 | Icons |
| Google Fonts | Archivo, Public Sans, IBM Plex Mono |

## Folder structure

```
track-pro-system/
├── index.html            # Main app: login screen + sidebar + all modules as sections
├── login.html            # Old link, redirects to index.html
├── css/
│   ├── style.css         # Main styles, dark mode, responsive, print
│   └── auth.css          # Login page styles
├── js/
│   ├── data.js           # Sample data: packages, couriers, routes, notifications, places
│   ├── script.js         # App logic (router, CRUD, live tracking, maps, reports)
│   ├── auth.js           # Login / register / logout, password hashing, sessions
│   └── india-map.js      # Offline outline map of India (fallback)
├── assets/
│   ├── favicon.svg
│   └── screenshots/      # Screenshots for the README and submission
├── docs/
│   └── PROJECT_REPORT.md # 1–2 page project report
└── README.md
```

## How to run

1. Download or clone the repository.
2. Open `index.html` in a browser (Chrome, Edge, Firefox).
   For the best result (GPS and address search) run a small local server instead of double-clicking:
   - VS Code: right-click `index.html` → **Open with Live Server**, or
   - `python -m http.server 5500` and open `http://localhost:5500/`
3. Sign in with a demo account, or create your own customer account:
   - Admin: **admin@trackpro.com / admin123**
   - Customer: **customer@trackpro.com / customer123**
4. Go to **Book Delivery**, choose a pickup and drop location, and press **Book delivery**. You will be taken to the live tracking page.

An internet connection is needed for the map, fonts and icons (they load from CDNs).

## Deploy on GitHub Pages

1. Push this folder to a public GitHub repository (e.g. `track-pro-system`).
2. Repository → **Settings → Pages** → Source: **Deploy from a branch** → Branch: `main`, folder `/ (root)` → Save.
3. After a minute the site is live at `https://<your-username>.github.io/track-pro-system/`.

Netlify / Vercel also work: drag and drop the folder, no build step is needed.

## Data storage (no database)

| Data | Stored as |
|---|---|
| Packages | Array of objects: `id, tracking_number, sender, receiver, status, pickup, drop, current_location, estimated_delivery, courier_id, route_id, timeline, created_at` |
| Couriers | Array: `id, name, contact, vehicle, vehicle_type, assigned_route, status, base, rating` |
| Routes | Array: `id, name, stops, assigned_courier, status` |
| Timeline | Array inside each package: `id, package_id, status, date, time, location, description` |
| Users | Array in localStorage `trackpro_users`: `name, email, role, salt, hash` (hashed password) |
| Session | `trackpro_session` in localStorage ("Keep me signed in") or sessionStorage |
| Persistence | `localStorage` key `trackpro_data_v3` (use **Reset demo data** in the profile menu to start again) |

## Screenshots

| Dashboard | Track package |
|---|---|
| ![Dashboard](assets/screenshots/02-dashboard.png) | ![Track package](assets/screenshots/03-track-package.png) |

| Book delivery | Live tracking after booking |
|---|---|
| ![Book delivery](assets/screenshots/05-book-delivery.png) | ![Live tracking](assets/screenshots/12-live-new-booking.png) |

| Package list | Delivery timeline |
|---|---|
| ![Packages](assets/screenshots/04-packages.png) | ![Timeline](assets/screenshots/08-timeline.png) |

| Routes | Couriers |
|---|---|
| ![Routes](assets/screenshots/06-routes.png) | ![Couriers](assets/screenshots/07-couriers.png) |

| Reports | Dark mode |
|---|---|
| ![Reports](assets/screenshots/10-reports.png) | ![Dark mode](assets/screenshots/13-dark-mode.png) |

| Login | Customer: My Deliveries |
|---|---|
| ![Login](assets/screenshots/01-login.png) | ![My Deliveries](assets/screenshots/16-customer-my-deliveries.png) |

| Mobile view | |
|---|---|
| ![Mobile](assets/screenshots/14-mobile-track.png) | |

## Demo video

_Add your YouTube link here._ The video should show: opening every page, the source code files, running the app, booking a delivery and watching it move live, and the mobile view.

## Author

_Your name_ – Free Web Development Internship Online, Data Alcott Systems
Task link: https://www.freeinternships.in/blog/
=======
# Delivery-Tracking-System
TrackPro is a delivery tracking system that enables customers to track packages in real time, check delivery status, and view estimated arrival times. It includes features such as package tracking, route visualization, status updates, and delivery notifications. The project aims to provide a simple and efficient delivery tracking experience.
>>>>>>> 812f7500bcce3bce036969711ab8862b3b1a5d5e
