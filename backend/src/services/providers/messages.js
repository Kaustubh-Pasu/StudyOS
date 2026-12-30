// StudyOS stores the AI's turns with the role 'model'; most providers call it
// 'assistant'.
//
// A user's message can carry `images`, as [{ mimeType, width, height, data }] with base64
// data. `withImages(text, images)` puts them in the provider's own format.
function toAssistantRoles(messages, withImages) {
  return messages.map(({ role, content, images }) => ({
    role: role === 'model' ? 'assistant' : role,
    content: images?.length ? withImages(content, images) : content,
  }));
}

function toChatMessages(system, messages, withImages) {
  const chat = toAssistantRoles(messages, withImages);
  return system ? [{ role: 'system', content: system }, ...chat] : chat;
}

module.exports = { toAssistantRoles, toChatMessages };
