((root) => {
  const normalize = value => String(value || '').trim().replace(/\s+/g,' ').toLowerCase();
  function matchReference(values,hint) {
    const matches = hint ? values.filter(value => normalize(value.name) === normalize(hint)) : [];
    return matches.length===1 ? matches[0] : null;
  }
  // Keep the established stock model: explicit package contents are stored in
  // its existing packageSize label, separate from the number of packages.
  function packageLabel(size,count) {
    return [String(size || '').trim(),count!=='' && count!=null ? 'contains '+count : ''].filter(Boolean).join(' · ') || null;
  }
  function aliasChoiceAllowed(policy,targetId) {
    return !!policy && !policy.blocked && !policy.exactNameIds.length && (!policy.aliasTargetId || policy.aliasTargetId===String(targetId));
  }
  const api={matchReference,packageLabel,aliasChoiceAllowed};
  root.captureDrafts=api;
  if(typeof module==='object')module.exports=api;
})(globalThis);
