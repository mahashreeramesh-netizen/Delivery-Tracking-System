# Project Report – TrackPro Delivery Tracking System

**Task ID:** WD-LOG-004  **Student code:** DAS-LOG-004
**Company:** Data Alcott Systems  **Internship:** Free Web Development Internship Online
**Student:** _your name_  **Date:** _submission date_

## 1. Objective

To build a frontend-only delivery tracking system in which a package can be booked, dispatched and followed in real time. The system had to cover package tracking by ID, a delivery timeline, package/courier/route management, simulated notifications, reports and login, using only HTML, CSS and JavaScript with no database.

## 2. Technologies used

- **HTML5** for the structure: one main page (`index.html`) with a sidebar and a section for each module, plus a separate `login.html`.
- **CSS3** for the design: CSS variables for the amber / white / light-yellow colour scheme, Grid and Flexbox layouts, media queries for tablets and phones, a dark theme and a print stylesheet for PDF reports.
- **JavaScript (ES6+)** for all logic: hash-based navigation, CRUD operations on arrays of objects, form validation, charts drawn with plain HTML/CSS, notifications and `localStorage` persistence.
- **Leaflet + OpenStreetMap** for the live map, **Nominatim** for address search and **OSRM** for road routes. These are free and need no API key.

## 3. Features implemented

| Module | What it does |
|---|---|
| Dashboard | Status counters, live fleet map, 7-day chart, status donut, recent updates |
| Book Delivery | Pickup / drop by address search, GPS or map click; road route, distance and ETA preview |
| Track Package | Status stepper, live courier marker, distance left, live ETA, courier info, timeline |
| Package Management | Search, filter, sort, edit, delete, dispatch, quick status update, CSV export |
| Delivery Routes | Create routes from ordered stops, assign couriers, route map |
| Courier Management | Add / edit / delete couriers, assign packages, live courier locations |
| Delivery Timeline | Timestamped history for each package and manual updates |
| Notifications | Automatic and manual (simulated SMS / email / push) notifications, unread badge |
| Reports | Success rate, on-time rate, average delivery time, courier performance, CSV / PDF export |
| Feedback | Star ratings and comments for delivered packages |
| Login / Register / Logout | Admin and customer accounts, hashed passwords in localStorage; customers see only their own deliveries |
| My Deliveries | Customer view with live progress of every delivery booked with their account |

**How live tracking works.** Each moving package stores its route (a list of coordinates), the progress it had at a known moment and that moment's time. Every second the app calculates the current progress from the clock, finds the matching point on the route and moves the marker there. When progress passes 90% the status becomes "Out for Delivery", and at 100% it becomes "Delivered"; each change adds a timeline entry and a notification. Because the position is calculated from time, a delivery keeps moving even when the app is closed.

## 4. Learning outcomes

_Write these in your own words. Examples to start from:_

- Structuring a single-page app with semantic HTML and hash routing.
- Managing data with arrays of objects and keeping it in `localStorage`.
- Using CSS variables to build a light and a dark theme from one stylesheet.
- Making layouts responsive with Grid, Flexbox and media queries.
- Working with a map library and free public APIs (geocoding, routing).
- Calculating distances with the Haversine formula and moving a point along a path.

## 5. Challenges and how they were solved

_Edit to match your own experience._

- **Smooth live movement without a server.** Saving the position every second would be slow, so the app stores only a starting point and time and calculates the position on the fly.
- **Free map services can be slow or offline.** Every network call has a timeout and a fallback (built-in city list, straight-line route, offline India outline map), so tracking never stops working.
- **Keeping statuses, timeline and notifications consistent.** All status changes go through one function (`setStatus`) that updates the package, adds a timeline entry and sends a notification together.
- **Mobile layout of wide tables and maps.** Tables scroll horizontally, the sidebar becomes a hamburger menu and maps resize on smaller screens.

## 6. Conclusion

TrackPro meets all the core requirements of the task and adds live map tracking, route visualisation, ETA, analytics, CSV/PDF export, customer feedback and dark mode. Possible next steps are a real backend (Node.js + MongoDB or Firebase) so several users share the same data, and real SMS / email notifications.

**Links:** GitHub _repo link_ · Live site _link_ · YouTube demo _link_ · Task: https://www.freeinternships.in/blog/
