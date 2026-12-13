// =====================================================================
// NIGHT DUTY REPORT - CONFIGURATION
// Edit only this file to change buildings, floors or report title.
// After editing, bump CACHE_VERSION in sw.js and the ?v= numbers in index.html.
// =====================================================================

window.APP_CONFIG = {
  reportTitle: "Control Duty - Night Surveillance Report",
  companyName: "", // optional, shown above the title in Excel

  // Google Sheet record (Project Tracker > Usage Log and Gemba Findings tabs).
  // Paste the web-app address of the sheet's script here. "" = off (the page works the same, no sign-in screen).
  // When set, people sign in once per phone with their Gmail, which must be on the sheet's "Users" tab.
  logUrl: "https://script.google.com/macros/s/AKfycbw4olj2h15DCxsLonFLpRUmoA3ds-MIWyBb4-aS_O_cfFinRIJ3EuhyPl8cd6bm94BD/exec",
  // Google sign-in Client ID (Google Cloud > Clients). Not a secret. The same ID goes at the top of Code.gs.
  googleClientId: "",

  // Photos placed side by side in one Excel row. Extra photos go to the next row.
  photosPerRow: 2,

  // Photo compression (keeps Excel small enough for WhatsApp)
  photoMaxSide: 1000,   // px, longest side
  photoQuality: 0.6,    // JPEG quality 0-1

  // Creator credit. Shown at the bottom of the app and from Settings > About & Suggestions.
  // Not printed in the Excel report. Set a keyword only if the card should be hidden behind
  // 5 taps on the title bar (then also set showFooter: false).
  // NOTE: this file is public, so the keyword is a convenience, not a security lock.
  credit: {
    keyword: "",                   // "" = no keyword needed
    heading: "Designed & Developed by",
    name: "Ahsanul Haque",
    role: "Manager - Production",
    units: ["HIP", "RPL", "SHINE"],
    photo: "icons/creator.jpg",    // "" = no photo
    contactNote: "Have a suggestion or need a new feature? Contact me:",
    phone: "+880 1844-665035",     // "" = hide Call and WhatsApp buttons
    whatsapp: true,                // show WhatsApp button for the same number
    email: "",                     // e.g. "name@company.com"; "" = hide
    copyright: "© 2026 Ahsanul Haque. All rights reserved.",  // shown in the About card only, never in the Excel report
    showFooter: true               // show "Designed & Developed by" at the bottom of the app
  },

  // Buildings in alphabetical order. Floors stay in the order given (physical order).
  // A building with no floors: leave floors as [] (floor is then not asked, Excel shows "-").
  // Order here = order in the app and in the Excel report.
  buildings: [
    { name: "ABS Plant",         floors: [] },
    { name: "Building 05",       floors: ["Ground Floor", "1st Floor", "B5 Assembly Floor"] },
    { name: "Building 15",       floors: ["Assembly Floor", "Ground Floor IMM", "WIP Store"] },
    { name: "Building 17 (IMM)", floors: [] },
    { name: "Metal Shed",        floors: [] },
    { name: "Tool Room",         floors: [] }
  ]
};

// =====================================================================
// GEMBA WALK REPORT - areas and finding categories.
// Users can also add their own areas on the phone.
// =====================================================================
window.APP_CONFIG.gemba = {
  reportTitle: "Gemba Walk Report",
  // Basic areas: always shown, users cannot hide or delete them.
  fixedAreas: ["IMM Floor", "Assembly Floor", "Store / Warehouse", "Utility", "Office / Common Area"],
  // Starting list: users can hide or rename these on their phone (and show hidden ones again).
  areas: [
    "B-15 IMM (Ground Floor)", "B-15 Assembly Floor", "B-15 WIP Store",
    "B-17 IMM", "B-05 IMM / Ground Floor", "B-05 Assembly Floor", "Platinum Assembly",
    "ABS Plating Plant", "CNC Machining", "Brass Die Casting", "Polishing & Finishing",
    "Tool Room / Mould Maintenance", "Metal Shed", "Raw Material Store", "FG Warehouse",
    "Utility (Compressor, Chiller, Generator, Substation)", "ETP / Waste Area"
  ],
  // Categories shown as chips when adding a finding ("Other" is added automatically).
  categories: ["Safety", "Quality", "5S & Housekeeping", "Machine & Equipment", "Material & WIP",
    "Manpower", "Waste (Muda)", "Visual Management"]
};
