// StudyOS stores the AI's turns with the role 'model'; most providers call it
// 'assistant'.
function toAssistantRoles(messages) {
  return messages.map(({ role, content }) => ({
    role: role === 'model' ? 'assistant' : role,
    content,
  }));
}

function toChatMessages(system, messages) {
  const chat = toAssistantRoles(messages);
  return system ? [{ role: 'system', content: system }, ...chat] : chat;
}

module.exports = { toAssistantRoles, toChatMessages };
