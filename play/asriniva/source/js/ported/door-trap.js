// Keep the native printer in charge of sensory prefixes and suppressed lines.
export function withDoorMessage(env, x, y, command, action, print) {
    if (!env?.extensions?.installed?.hasListeners('door_message')) return print();
    const messages = env.startModule('messages').environment;
    const previous = messages.doorMessage;
    messages.doorMessage = (format, args) => {
        messages.doorMessage = undefined;
        const message = messages.formatMessage(format, args);
        return env.extensionDoorMessage(x, y, command, action, message) || message;
    };
    try {
        return print();
    } finally {
        messages.doorMessage = previous;
    }
}

// Door commands provide the square. Other trapped containers use their native line.
export function triggerDoorTrap(c, x, y, command, bodypart) {
    return withDoorMessage('moduleKey' in c && c.moduleKey, x, y, command, 'trapped',
        () => c.b_trapped('door', bodypart));
}
