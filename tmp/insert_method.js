#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const filePath = 'packages/coding-agent/src/modes/interactive/interactive-mode.ts';
const methodPath = '/tmp/todos_method.ts';

let content = fs.readFileSync(filePath, 'utf8');
const method = fs.readFileSync(methodPath, 'utf8');

// Find the line with "private async handleClearCommand"
const lines = content.split('\n');
let insertIndex = -1;

for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('private async handleClearCommand')) {
        insertIndex = i;
        break;
    }
}

if (insertIndex === -1) {
    console.error('ERROR: Could not find insertion point');
    process.exit(1);
}

// Insert the method before handleClearCommand
lines.splice(insertIndex, 0, method);

// Write back
fs.writeFileSync(filePath, lines.join('\n'), 'utf8');
console.log('Successfully added handleTodosCommand method');
