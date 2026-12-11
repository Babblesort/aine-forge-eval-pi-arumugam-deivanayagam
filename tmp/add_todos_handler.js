const fs = require('fs');

const filePath = 'packages/coding-agent/src/modes/interactive/interactive-mode.ts';
let content = fs.readFileSync(filePath, 'utf8');

const searchStr = `			if (text === "/hotkeys") {
				this.handleHotkeysCommand();
				this.editor.setText("");
				return;
			}
			if (text === "/fork") {`;

const replacementStr = `			if (text === "/hotkeys") {
				this.handleHotkeysCommand();
				this.editor.setText("");
				return;
			}
			if (text === "/todos") {
				this.handleTodosCommand();
				this.editor.setText("");
				return;
			}
			if (text === "/fork") {`;

if (content.includes(searchStr)) {
    content = content.replace(searchStr, replacementStr);
    fs.writeFileSync(filePath, content, 'utf8');
    console.log("Successfully added /todos command handler dispatch");
} else {
    console.log("ERROR: Could not find the insertion point");
}
