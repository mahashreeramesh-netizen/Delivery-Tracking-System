/* =========================================================================
   TrackPro – Delivery Tracking System
   data.js : Seed / sample data (NO DATABASE)
   -------------------------------------------------------------------------
   All data lives in plain JavaScript arrays and objects. On first load this
   seed data is copied into localStorage so changes survive a page refresh.
   Use "Reset demo data" in the profile menu to restore these values.
   ========================================================================= */

/* ---------- Tracking statuses (key -> display info) ---------- */
const STATUSES = {
  "pending":          { label: "Pending",          icon: "fa-box",          desc: "Order received, not yet processed" },
  "in-transit":       { label: "In Transit",       icon: "fa-truck-fast",   desc: "Package is on its way" },
  "out-for-delivery": { label: "Out for Delivery", icon: "fa-location-dot", desc: "Out for final delivery" },
  "delivered":        { label: "Delivered",        icon: "fa-circle-check", desc: "Successfully delivered" },
  "failed":           { label: "Failed",           icon: "fa-circle-xmark", desc: "Delivery failed / attempted" }
};

/* Normal order a package moves through (Failed is a possible end state) */
const STATUS_FLOW = ["pending", "in-transit", "out-for-delivery", "delivered"];

/* ---------- Live tracking settings ----------
   Deliveries move at an accelerated "demo speed" so you can watch them live.
   1 real minute of driving on screen = DEMO_KM_PER_MIN kilometres on the road. */
const LIVE_SETTINGS = {
  DEMO_KM_PER_MIN: 120,      // e.g. a 600 km trip takes 5 minutes on screen
  MIN_DEMO_MINUTES: 2,       // even short trips take at least 2 minutes
  OUT_FOR_DELIVERY_AT: 0.9,  // status flips to "Out for Delivery" at 90% of the route
  REAL_AVG_SPEED_KMH: 45     // used for the real-world ETA estimate
};

/* ---------- Known places (lat, lng) ----------
   Used for: offline geocoding fallback, seed data, and naming the place a
   courier is currently passing ("Near Nagpur"). */
const PLACES = {
  "Delhi": [28.6139, 77.2090],   "Noida": [28.5355, 77.3910],      "Gurugram": [28.4595, 77.0266],
  "Lucknow": [26.8467, 80.9462], "Jaipur": [26.9124, 75.7873],     "Ahmedabad": [23.0225, 72.5714],
  "Kolkata": [22.5726, 88.3639], "Mumbai": [19.0760, 72.8777],     "Pune": [18.5204, 73.8567],
  "Hyderabad": [17.3850, 78.4867], "Bengaluru": [12.9716, 77.5946], "Chennai": [13.0827, 80.2707],
  "Coimbatore": [11.0168, 76.9558], "Nagpur": [21.1458, 79.0882],  "Bhopal": [23.2599, 77.4126],
  "Indore": [22.7196, 75.8577],  "Surat": [21.1702, 72.8311],      "Vadodara": [22.3072, 73.1812],
  "Udaipur": [24.5854, 73.7125], "Agra": [27.1767, 78.0081],       "Kanpur": [26.4499, 80.3319],
  "Varanasi": [25.3176, 82.9739], "Patna": [25.5941, 85.1376],     "Vijayawada": [16.5062, 80.6480],
  "Nellore": [14.4426, 79.9865], "Vellore": [12.9165, 79.1325],    "Salem": [11.6643, 78.1460],
  "Kurnool": [15.8281, 78.0373], "Anantapur": [14.6819, 77.6006],  "Kolhapur": [16.7050, 74.2433],
  "Belagavi": [15.8497, 74.4977], "Hubballi": [15.3647, 75.1240],  "Nashik": [19.9975, 73.7898],
  "Gwalior": [26.2183, 78.1828], "Dhanbad": [23.7957, 86.4304],    "Madurai": [9.9252, 78.1198],
  "Mysuru": [12.2958, 76.6394],  "Kochi": [9.9312, 76.2673],       "Visakhapatnam": [17.6868, 83.2185],
  "Bhubaneswar": [20.2961, 85.8245], "Raipur": [21.2514, 81.6296], "Chandigarh": [30.7333, 76.7794],
  "Tiruchirappalli": [10.7905, 78.7047], "Krishnagiri": [12.5266, 78.2150], "Kanchipuram": [12.8342, 79.7036]
};

/* ---------- Small helpers used only to build the seed data ---------- */
function seedDate(offsetDays) {               // "YYYY-MM-DD" for today + offset
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}
function place(name) {                          // { name, lat, lng } from PLACES
  return { name, lat: PLACES[name][0], lng: PLACES[name][1] };
}
let seedEventId = 1;
function ev(pkgId, offsetDays, time, status, location, description) {
  return { id: seedEventId++, package_id: pkgId, status, date: seedDate(offsetDays), time, location, description };
}

/* ---------- Packages ----------
   progress = how far along the route the package is (0 = pickup, 1 = drop).
   Packages that are "in-transit" / "out-for-delivery" keep moving live. */
const SEED_PACKAGES = [
  { id: 1, owner_email: "customer@trackpro.com", tracking_number: "TRK-2026-001", sender: "Amazon", receiver: "John Smith", receiver_phone: "+91 98400 11223",
    pickup: place("Mumbai"), drop: place("Delhi"), weight: 1.2, status: "in-transit", progress: 0.42,
    estimated_delivery: seedDate(2), courier_id: 2, route_id: 2, created_at: seedDate(-2),
    timeline: [
      ev(1, -2, "10:00", "pending", "Mumbai", "Order received from Amazon"),
      ev(1, -1, "08:30", "in-transit", "Mumbai Hub", "Picked up by courier and departed origin hub")
    ] },
  { id: 2, tracking_number: "TRK-2026-002", sender: "Flipkart", receiver: "Sarah Johnson", receiver_phone: "+91 98840 55667",
    pickup: place("Delhi"), drop: place("Noida"), weight: 0.6, status: "delivered", progress: 1,
    estimated_delivery: seedDate(-1), courier_id: 1, route_id: 1, created_at: seedDate(-3),
    timeline: [
      ev(2, -3, "14:00", "pending", "Delhi", "Order received from Flipkart"),
      ev(2, -2, "09:00", "in-transit", "Delhi Hub", "Shipment processed at hub"),
      ev(2, -1, "09:00", "out-for-delivery", "Noida", "Out for delivery with Rajesh Kumar"),
      ev(2, -1, "14:30", "delivered", "Noida", "Delivered to customer. Signed by Sarah")
    ] },
  { id: 3, owner_email: "customer@trackpro.com", tracking_number: "TRK-2026-003", sender: "Myntra", receiver: "Priya Sharma", receiver_phone: "+91 90030 44556",
    pickup: place("Bengaluru"), drop: place("Chennai"), weight: 0.9, status: "out-for-delivery", progress: 0.91,
    estimated_delivery: seedDate(0), courier_id: 3, route_id: 3, created_at: seedDate(-2),
    timeline: [
      ev(3, -2, "11:20", "pending", "Bengaluru", "Order received from Myntra"),
      ev(3, -1, "07:45", "in-transit", "Bengaluru Hub", "Departed origin hub"),
      ev(3, 0, "08:05", "out-for-delivery", "Chennai", "Out for delivery with Arun Prakash")
    ] },
  { id: 4, tracking_number: "TRK-2026-004", sender: "Nykaa", receiver: "Karthik Raja", receiver_phone: "+91 97910 77889",
    pickup: place("Chennai"), drop: place("Coimbatore"), weight: 0.4, status: "pending", progress: 0,
    estimated_delivery: seedDate(2), courier_id: 6, route_id: 3, created_at: seedDate(0),
    timeline: [ ev(4, 0, "09:40", "pending", "Chennai", "Order received from Nykaa") ] },
  { id: 5, tracking_number: "TRK-2026-005", sender: "Croma", receiver: "Anita Desai", receiver_phone: "+91 99200 33445",
    pickup: place("Pune"), drop: place("Mumbai"), weight: 4.5, status: "failed", progress: 1,
    estimated_delivery: seedDate(-1), courier_id: 4, route_id: 4, created_at: seedDate(-4),
    timeline: [
      ev(5, -4, "12:00", "pending", "Pune", "Order received from Croma"),
      ev(5, -3, "10:30", "in-transit", "Pune Hub", "Departed origin hub"),
      ev(5, -1, "09:15", "out-for-delivery", "Mumbai", "Out for delivery with Vikram Singh"),
      ev(5, -1, "17:40", "failed", "Mumbai", "Delivery attempted. Customer not available")
    ] },
  { id: 6, tracking_number: "TRK-2026-006", sender: "Amazon", receiver: "Rahul Verma", receiver_phone: "+91 98110 22334",
    pickup: place("Kolkata"), drop: place("Lucknow"), weight: 2.1, status: "in-transit", progress: 0.18,
    estimated_delivery: seedDate(3), courier_id: 5, route_id: 5, created_at: seedDate(-1),
    timeline: [
      ev(6, -1, "16:00", "pending", "Kolkata", "Order received from Amazon"),
      ev(6, 0, "07:30", "in-transit", "Kolkata Hub", "Departed origin hub")
    ] },
  { id: 7, owner_email: "customer@trackpro.com", tracking_number: "TRK-2026-007", sender: "Meesho", receiver: "Divya Nair", receiver_phone: "+91 94440 66778",
    pickup: place("Hyderabad"), drop: place("Bengaluru"), weight: 0.7, status: "delivered", progress: 1,
    estimated_delivery: seedDate(-2), courier_id: 3, route_id: 3, created_at: seedDate(-5),
    timeline: [
      ev(7, -5, "10:10", "pending", "Hyderabad", "Order received from Meesho"),
      ev(7, -4, "08:00", "in-transit", "Hyderabad Hub", "Departed origin hub"),
      ev(7, -3, "09:30", "out-for-delivery", "Bengaluru", "Out for delivery"),
      ev(7, -3, "13:05", "delivered", "Bengaluru", "Delivered at front door")
    ] },
  { id: 8, tracking_number: "TRK-2026-008", sender: "Flipkart", receiver: "Mohammed Irfan", receiver_phone: "+91 98450 99001",
    pickup: place("Ahmedabad"), drop: place("Jaipur"), weight: 3.0, status: "delivered", progress: 1,
    estimated_delivery: seedDate(-3), courier_id: 2, route_id: 2, created_at: seedDate(-6),
    timeline: [
      ev(8, -6, "13:00", "pending", "Ahmedabad", "Order received from Flipkart"),
      ev(8, -5, "09:20", "in-transit", "Ahmedabad Hub", "Departed origin hub"),
      ev(8, -4, "08:40", "out-for-delivery", "Jaipur", "Out for delivery"),
      ev(8, -4, "12:15", "delivered", "Jaipur", "Delivered to security desk")
    ] },
  { id: 9, owner_email: "customer@trackpro.com", tracking_number: "TRK-2026-009", sender: "Ajio", receiver: "Sneha Iyer", receiver_phone: "+91 90000 12121",
    pickup: place("Mumbai"), drop: place("Hyderabad"), weight: 1.0, status: "pending", progress: 0,
    estimated_delivery: seedDate(3), courier_id: null, route_id: null, created_at: seedDate(0),
    timeline: [ ev(9, 0, "11:05", "pending", "Mumbai", "Order received from Ajio") ] },
  { id: 10, tracking_number: "TRK-2026-010", sender: "Reliance Digital", receiver: "Arjun Menon", receiver_phone: "+91 97000 34343",
    pickup: place("Chennai"), drop: place("Bengaluru"), weight: 6.2, status: "delivered", progress: 1,
    estimated_delivery: seedDate(-5), courier_id: 3, route_id: 3, created_at: seedDate(-7),
    timeline: [
      ev(10, -7, "10:00", "pending", "Chennai", "Order received from Reliance Digital"),
      ev(10, -6, "08:10", "in-transit", "Chennai Hub", "Departed origin hub"),
      ev(10, -5, "09:00", "out-for-delivery", "Bengaluru", "Out for delivery"),
      ev(10, -5, "11:45", "delivered", "Bengaluru", "Delivered to customer")
    ] },
  { id: 11, tracking_number: "TRK-2026-011", sender: "Amazon", receiver: "Lakshmi Rao", receiver_phone: "+91 98765 00011",
    pickup: place("Delhi"), drop: place("Lucknow"), weight: 1.5, status: "in-transit", progress: 0.66,
    estimated_delivery: seedDate(1), courier_id: 1, route_id: 5, created_at: seedDate(-2),
    timeline: [
      ev(11, -2, "15:30", "pending", "Delhi", "Order received from Amazon"),
      ev(11, -1, "06:50", "in-transit", "Delhi Hub", "Departed origin hub")
    ] },
  { id: 12, tracking_number: "TRK-2026-012", sender: "Tata Cliq", receiver: "Ravi Teja", receiver_phone: "+91 90101 23232",
    pickup: place("Pune"), drop: place("Mumbai"), weight: 2.4, status: "delivered", progress: 1,
    estimated_delivery: seedDate(-2), courier_id: 4, route_id: 4, created_at: seedDate(-4),
    timeline: [
      ev(12, -4, "09:00", "pending", "Pune", "Order received from Tata Cliq"),
      ev(12, -3, "10:00", "in-transit", "Pune Hub", "Departed origin hub"),
      ev(12, -2, "08:30", "out-for-delivery", "Mumbai", "Out for delivery"),
      ev(12, -2, "10:50", "delivered", "Mumbai", "Delivered to customer")
    ] }
];

/* ---------- Couriers ---------- */
const SEED_COURIERS = [
  { id: 1, name: "Rajesh Kumar", contact: "+91 98765 43210", vehicle: "KA-01-AB-1234", vehicle_type: "Bike",  assigned_route: 1, status: "active",   base: "Delhi",     rating: 4.8 },
  { id: 2, name: "Suresh Patel", contact: "+91 98250 11122", vehicle: "GJ-01-CD-5678", vehicle_type: "Van",   assigned_route: 2, status: "active",   base: "Mumbai",    rating: 4.6 },
  { id: 3, name: "Arun Prakash", contact: "+91 94440 22233", vehicle: "TN-09-EF-9012", vehicle_type: "Bike",  assigned_route: 3, status: "active",   base: "Bengaluru", rating: 4.9 },
  { id: 4, name: "Vikram Singh", contact: "+91 99200 33344", vehicle: "MH-12-GH-3456", vehicle_type: "Van",   assigned_route: 4, status: "active",   base: "Pune",      rating: 4.2 },
  { id: 5, name: "Abhishek Das", contact: "+91 98300 44455", vehicle: "WB-02-IJ-7890", vehicle_type: "Truck", assigned_route: 5, status: "active",   base: "Kolkata",   rating: 4.5 },
  { id: 6, name: "Meena Kumari", contact: "+91 97000 55566", vehicle: "TN-07-KL-2345", vehicle_type: "Bike",  assigned_route: null, status: "off-duty", base: "Chennai", rating: 4.7 }
];

/* ---------- Routes (ordered stops) ---------- */
const SEED_ROUTES = [
  { id: 1, name: "Route A - NCR Local",       stops: ["Delhi", "Gurugram", "Noida"],                      assigned_courier: 1, status: "active" },
  { id: 2, name: "Route B - West Corridor",   stops: ["Mumbai", "Ahmedabad", "Jaipur", "Delhi"],          assigned_courier: 2, status: "active" },
  { id: 3, name: "Route C - South Loop",      stops: ["Hyderabad", "Bengaluru", "Chennai", "Coimbatore"], assigned_courier: 3, status: "active" },
  { id: 4, name: "Route D - Pune Express",    stops: ["Pune", "Mumbai"],                                  assigned_courier: 4, status: "active" },
  { id: 5, name: "Route E - North East Link", stops: ["Kolkata", "Patna", "Lucknow", "Delhi"],            assigned_courier: 5, status: "planned" }
];

/* ---------- Notifications (simulated) ---------- */
const SEED_NOTIFICATIONS = [
  { id: 1, type: "out-for-delivery", title: "Out for delivery", message: "TRK-2026-003 is out for delivery to Priya Sharma.", time: seedDate(0) + " 08:05", read: false },
  { id: 2, type: "in-transit",       title: "In transit",       message: "TRK-2026-006 departed Kolkata Hub.",                 time: seedDate(0) + " 07:30", read: false },
  { id: 3, type: "failed",           title: "Delivery failed",  message: "TRK-2026-005 delivery attempt failed. Customer not available.", time: seedDate(-1) + " 17:40", read: true },
  { id: 4, type: "delivered",        title: "Delivered",        message: "TRK-2026-002 was delivered to Sarah Johnson.",       time: seedDate(-1) + " 14:30", read: true }
];

/* ---------- Customer feedback ---------- */
const SEED_FEEDBACK = [
  { id: 1, tracking_number: "TRK-2026-002", name: "Sarah Johnson", rating: 5, comment: "Super fast delivery and very polite courier!", date: seedDate(-1) },
  { id: 2, tracking_number: "TRK-2026-007", name: "Divya Nair",    rating: 4, comment: "Arrived on time, packaging was good.",         date: seedDate(-3) },
  { id: 3, tracking_number: "TRK-2026-010", name: "Arjun Menon",   rating: 5, comment: "Heavy item handled with care. Thanks!",        date: seedDate(-5) }
];

/* ---------- Demo user (simulated login) ---------- */
// Admin sees and manages everything. Customer sees only deliveries booked for their email.
const DEMO_USERS = [
  { name: "Admin User",   email: "admin@trackpro.com",    password: "admin123",    role: "Admin" },
  { name: "Priya Sharma", email: "customer@trackpro.com", password: "customer123", role: "Customer" }
];
