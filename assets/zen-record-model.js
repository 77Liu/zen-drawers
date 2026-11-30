/* Read legacy fields without migrating or deleting them on application launch. */
window.ZenRecordModel = (() => {
  function questionBody(question, draft) {
    const parts = [];
    const add = (name, text) => {
      if (typeof text === 'string' && text.trim() && !parts.some(p => p.text.trim() === text.trim())) parts.push({ name, text });
    };
    if (typeof question.record === 'string') {
      if (typeof draft !== 'string' || draft === question.recordDraft || !draft.trim() || draft.trim() === question.record.trim()) return question.record;
      add('当前记录', question.record);
      add('未提交回答草稿', draft);
    } else {
      add('已有记录', question.detail);
      add('已有回答', question.answer);
      add('未提交回答草稿', draft);
    }
    return parts.length === 1 ? parts[0].text : parts.map(p => '## ' + p.name + '\n\n' + p.text).join('\n\n');
  }
  function questionDone(question) {
    return typeof question.completed === 'boolean' ? question.completed : !!question.answeredAt || !!question.answer?.trim();
  }
  return { questionBody, questionDone };
})();
