// One place for the facts the public pages print. Change them here (or with env vars) and every page follows.
export const site = {
  name: "Margarakshak",
  github: import.meta.env.VITE_GITHUB_URL || "https://github.com/AyushT05",
  // Printed on the privacy policy. Set VITE_CONTACT_EMAIL at build time; until then the policy points to GitHub.
  contactEmail: import.meta.env.VITE_CONTACT_EMAIL || "",
  policyUpdated: "20 December 2026",
  retentionDays: 7, // keep in step with RETENTION_DAYS in supabase/functions/purge-expired-travel-cards
  apk: {
    manifestUrl: "/downloads/latest.json", // written by `npm run apk`
    fallbackVersion: "1.0.0",
    packageName: "com.ayusht05.locationshare",
  },
  emergency: [
    { n: "112", label: "All emergencies" },
    { n: "100", label: "Police" },
    { n: "108", label: "Ambulance" },
    { n: "101", label: "Fire" },
    { n: "1091", label: "Women\u2019s helpline" },
    { n: "1363", label: "Tourist helpline" },
  ],
  nav: [
    { to: "/#how", label: "How it works" },
    { to: "/#travellers", label: "Traveller app" },
    { to: "/#engine", label: "Safety engine" },
    { to: "/#responders", label: "Responders" },
    { to: "/#privacy", label: "Privacy" },
  ],
};
