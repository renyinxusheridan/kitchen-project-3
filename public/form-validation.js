((root) => {
  // The existing ingredient API requires a trimmed name (1–100 characters),
  // finite positive quantity, and trimmed unit (1–40 characters).
  function requiredError(kind, value) {
    const text = String(value ?? '').trim();
    if (kind === 'name') return !text ? 'Item name is required.' : text.length > 100 ? 'Use 100 characters or fewer.' : '';
    if (kind === 'unit') return !text ? 'Unit is required.' : text.length > 40 ? 'Use 40 characters or fewer.' : '';
    if (kind === 'quantity') return !text ? 'Enter a quantity.' : !Number.isFinite(Number(text)) || Number(text) <= 0 ? 'Enter a quantity greater than zero.' : '';
    return '';
  }
  function focusFirst(form) {
    const input = [...form.querySelectorAll('input,select')].find(el => !el.disabled && !el.validity.valid);
    if (!input) return;
    let parent = input.parentElement;
    while (parent && parent !== form) { if (parent.tagName === 'DETAILS') parent.open = true; parent = parent.parentElement; }
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'center', behavior: 'instant' });
  }
  function bind(input, kind, { initial = false } = {}) {
    if (input._requiredValidation) return input._requiredValidation;
    input.dataset.requiredKind = kind;
    const label = document.querySelector('label[for="' + input.id + '"]');
    if (label && !input.hasAttribute('aria-label')) input.setAttribute('aria-label', label.textContent.trim());
    if (label && !label.querySelector('.required-label')) {
      const badge = document.createElement('span');
      badge.className = 'required-label'; badge.textContent = 'Required'; badge.setAttribute('aria-hidden','true');
      label.append(badge);
    }
    const error = document.createElement('p');
    error.id = input.id + '-error'; error.className = 'field-error'; error.hidden = true;
    input.after(error);
    input.setAttribute('aria-describedby', [input.getAttribute('aria-describedby'), error.id].filter(Boolean).join(' '));
    let touched = initial;
    function refresh(show = touched) {
      touched = show;
      const text = input.disabled ? '' : requiredError(kind, input.value);
      input.setCustomValidity(text);
      error.textContent = show ? text : '';
      error.hidden = !show || !text;
      if (show && text) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      input.dispatchEvent(new CustomEvent('kitchen:validationchange', { bubbles: true }));
      return !text;
    }
    function clear() { touched = false; input.setCustomValidity(''); input.removeAttribute('aria-invalid'); error.hidden = true; error.textContent = ''; }
    const validation = { refresh, clear };
    input._requiredValidation = validation;
    input.addEventListener('input', () => refresh(true));
    input.addEventListener('change', () => refresh(touched));
    input.addEventListener('blur', () => refresh(true));
    if (initial) refresh(true);
    return validation;
  }
  function validate(form) {
    let valid = true;
    for (const input of form.querySelectorAll('[data-required-kind]')) {
      if (!input.disabled && !input._requiredValidation.refresh(true)) valid = false;
    }
    if (!valid) focusFirst(form);
    return valid;
  }
  function bindManual(form, quantityName) {
    form.noValidate = true;
    bind(form.elements.name, 'name');
    bind(form.elements[quantityName], 'quantity');
    bind(form.elements.unit, 'unit');
    if (form.elements.unit._customInput) bind(form.elements.unit._customInput, 'unit');
    form.addEventListener('reset', () => {
      for (const input of form.querySelectorAll('[data-required-kind]')) input._requiredValidation.clear();
    });
  }
  function readDraft(form, quantityName) {
    const fields=form.elements;
    return {name:fields.name.value,quantity:fields[quantityName].value,unit:root.kitchenUnits.value(fields.unit),
      packageSize:fields.packageSize?.value||'',categoryId:fields.categoryId?.value||'',storageId:fields.storageId?.value||'',expiryDate:fields.expiryDate?.value||''};
  }
  root.kitchenValidation = { requiredError, bind, validate, focusFirst, bindManual, readDraft };
  if (typeof module === 'object') module.exports = { requiredError };
})(globalThis);
