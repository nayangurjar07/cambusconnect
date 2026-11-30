// Zero-trust legacy portal redirect: routes all legacy pages to the hardened React SPA gateway (/login).
document.addEventListener('DOMContentLoaded', () => {
  const target = '/login';
  if (window.location.pathname !== target) {
    window.location.replace(target);
  }
});
