# Cambus Connect — User Quick-Start Reference Cards

Print or share these single-section guides directly with pilot admins, drivers, and participating students.

---

## Card 1: For Transport Administrators (Web Command Center)

**Login URL:** `https://<your-college>.cambusconnect.in` (Select **Admin** tab)

### Daily & Setup Workflow
1. **Live Fleet Dashboard:** View active buses on the map, live occupancy (`Headcount / Capacity`), and amber alerts if a bus stops transmitting GPS.
2. **Add Buses & Stops:** Go to **Fleet / Routes** -> Create a Bus (`Bus #12`), set capacity, and add sequential pickup stops + target times.
3. **Bulk Import Students (CSV):**
   - Go to **Students -> Import CSV** -> Download template or use UTF-8 CSV with columns:
     `name,email,collegeId,phone,parentPhone,busRoute,pickupStop,assignedBusNumber,passValidity,status`
   - Set `status` to `Active` and `passValidity` in `YYYY-MM-DD` format (e.g., `2027-06-30`).
4. **Manage Drivers & Shifts:** Add Primary Driver, Secondary Driver, Primary Conductor, or Secondary Conductor for each bus.
5. **Audit & Fraud Control:**
   - Suspend any lost/misused student pass instantly from the **Students** list.
   - Review timestamped **Boarding Logs** (`valid`, `invalid`, `anti-passback locked`) and reset a student's **24-hour device lock** only after verifying legitimate phone replacement.

---

## Card 2: For Bus Drivers & Conductors (Android App)

**App:** Open **Cambus Connect** Android App -> Select **Driver** tab -> Sign in with assigned Email & Password.

### Before Starting Every Trip
1. Confirm your assigned **Bus Number** and **Role** (`Primary Driver`, `Secondary Driver`, or `Conductor`).
2. Tap **Start GPS Broadcast** (`LocationForegroundService` notification will appear — do **not** swipe away or force-close the app).
3. You may safely lock the phone screen or place it on the dashboard; live GPS updates continue automatically.

### Boarding Students at Each Stop
1. Open the **QR Scanner** tab on the Driver Cockpit and allow **Camera** permission.
2. Point the camera at the student's **Live Rotating QR Pass** (static screenshots older than ~15 seconds are automatically rejected).
3. **Scan Signals:**
   - **GREEN (`VALID PASS • BOARDED`)**: Student verified, seat headcount updated `+1`.
   - **RED / AMBER (`EXPIRED` / `SUSPENDED` / `COOLDOWN`)**: Wait for the QR pass to refresh live on the student's own phone, or verify if already scanned on the current shift.
4. At the end of the shift at campus, tap **Stop Broadcast** to preserve battery.

---

## Card 3: For Students (Mobile Web & Android App)

**Access:** Visit `https://<your-college>.cambusconnect.in` (or open **Cambus Connect** Android App) -> Select **Student** tab -> Sign in using your **College ID / Email** or **Institutional Google SSO**.

### Using Your Portal Every Day
1. **Track Your Bus Live:**
   - Open the **Track Bus** view to watch your assigned bus move live on the map with current route status and stop schedule.
2. **Show Your Digital Pass When Boarding:**
   - Open the **Digital Pass** tab before reaching the bus door.
   - A **cryptographic QR code refreshes automatically every 15 seconds** — make sure mobile data/Wi-Fi is connected briefly to keep device clock synced.
3. **Important Rules (No Account Sharing):**
   - **Do NOT screenshot your pass:** Screenshots expire in seconds and will turn **RED** on the driver's scanner.
   - **Single-Phone Binding:** Your pass locks to the phone you sign in with (`24-hour device switch cooldown`). Avoid logging into friends' phones, or your pass will lock temporarily for security.
   - If you buy a new phone, contact your **College Transport Desk** to authorize a device reset.
