// Password visibility toggle — delegated once per page so any number of
// .password-toggle buttons work without per-field wiring. The button is
// expected to carry data-target="<input id>". Flipping the pressed state
// swaps the input type and updates its own aria-label, which the screen
// reader uses to announce the state change.
(function () {
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('.password-toggle');
    if (!btn) return;
    e.preventDefault();
    const id = btn.dataset.target;
    const input = id ? document.getElementById(id) : btn.closest('.password-wrap')?.querySelector('input');
    if (!input) return;
    const nextShown = input.type === 'password';
    input.type = nextShown ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(nextShown));
    btn.setAttribute('aria-label', nextShown ? 'Hide password' : 'Show password');
    // Keep focus on the input so sighted keyboard users don't lose context.
    input.focus();
  });
})();
