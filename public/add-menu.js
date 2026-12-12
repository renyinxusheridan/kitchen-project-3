(() => {
  const ui = globalThis.kitchenUI;
  const container = document.querySelector('#floating-add-container');
  const toggle = document.querySelector('#floating-add');
  const actions = document.querySelector('#add-methods');
  const backdrop = document.querySelector('#add-menu-backdrop');
  const buttons = [...actions.querySelectorAll('button')];
  let expanded = false;

  function close(restoreFocus = false) {
    expanded = false;
    container.classList.remove('is-open');
    actions.inert = true;
    actions.setAttribute('aria-hidden', 'true');
    backdrop.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    updateLabel();
    if (restoreFocus) toggle.focus();
  }
  function updateLabel() {
    toggle.setAttribute('aria-label', expanded ? 'Close add menu' : 'Add to ' + (ui.view().selected === 'shopping' ? 'Shopping List' : 'My Kitchen'));
  }
  function open(focusFirst = false) {
    if (container.inert || container.hidden) return;
    expanded = true;
    actions.inert = false;
    actions.setAttribute('aria-hidden', 'false');
    backdrop.hidden = false;
    container.classList.add('is-open');
    toggle.setAttribute('aria-expanded', 'true');
    updateLabel();
    if (focusFirst) buttons[0].focus({ preventScroll: true });
  }
  toggle.addEventListener('click', () => expanded ? close(true) : open(true));
  backdrop.addEventListener('click', () => close(true));
  document.addEventListener('keydown', event => {
    if (!expanded) return;
    if (event.key === 'Escape') { event.preventDefault(); close(true); }
    if (container.contains(event.target) && ['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      const index = buttons.indexOf(document.activeElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 :
        (index + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next].focus();
    }
  });
  document.addEventListener('focusin', event => {
    if (expanded && !container.contains(event.target)) close();
  });
  buttons.forEach(button => button.addEventListener('click', () => {
    const destination = ui.view().selected;
    close(true); // Keep a stable dialog return target, never an inert action.
    if (button.dataset.addMethod === 'manual') {
      (destination === 'shopping' ? globalThis.openManualShopping : globalThis.openManualIngredient)();
    } else globalThis.kitchenCapture.begin(button.dataset.addMethod, destination);
  }));
  function syncView() { close(); container.hidden = ui.view().comparing; updateLabel(); }
  document.addEventListener('kitchen:viewchange', syncView);
  globalThis.kitchenAdd = { close };
  syncView();
})();
