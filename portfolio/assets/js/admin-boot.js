// Runs before the admin page draws. When this browser holds a saved sign-in, show a loading
// screen instead of the sign-in box while admin.js confirms it with Supabase. That also stops
// anyone typing into the sign-in box while an old session is still being checked or signed out.
// admin.js removes the class as soon as it knows which screen to show.
(function () {
  try {
    const signedInAt = Number(localStorage.getItem("ea_admin_session_ts") || 0);
    const recent = signedInAt && Date.now() - signedInAt < 36e5;
    const savedSession = Object.keys(localStorage).some((key) => /^sb-.+-auth-token$/.test(key));
    if (!recent && !savedSession) return;
    const root = document.documentElement;
    root.classList.add("admin-restoring");
    // If admin.js never answers, fall back to the sign-in box.
    setTimeout(() => root.classList.remove("admin-restoring"), 12000);
  } catch (error) {
    // Storage blocked: the sign-in box shows as usual.
  }
})();
