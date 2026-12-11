
	private handleTodosCommand(): void {
		this.clearStatusIndicator();
		try {
			const { execSync } = require("child_process");
			const cwd = this.session.cwd;

			// Search for TODO comments in the codebase
			let output: string;
			try {
				const grepCmd = 'grep -r "TODO" --include="*.ts" --include="*.js" --include="*.tsx" --include="*.jsx" --include="*.py" --include="*.java" --include="*.go" --include="*.rs" --include="*.cpp" --include="*.c" --include="*.h" --include="*.cs" --include="*.rb" --include="*.php" --include="*.swift" --include="*.kt" --include="*.scala" --include="*.sh" --include="*.bash" --include="*.zsh" --include="*.fish" --include="*.vim" --include="*.lua" --include="*.r" --include="*.R" --include="*.sql" --include="*.md" --include="*.txt" .';
				output = execSync(grepCmd, { cwd, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 }).trim();
			} catch (error: any) {
				// grep returns exit code 1 when no matches found
				if (error.status === 1) {
					output = "";
				} else {
					throw error;
				}
			}

			if (!output) {
				this.chatContainer.addChild(new Spacer(1));
				this.chatContainer.addChild(new ThemedText(() => theme.fg("muted", "No TODOs found in the codebase"), 1, 1));
				this.ui.requestRender();
				return;
			}

			// Parse and format the output
			const lines = output.split("\n").filter((line) => line.trim());
			const todos: Array<{ file: string; line: string; content: string }> = [];

			for (const line of lines) {
				const match = line.match(/^([^:]+):(.+)$/);
				if (match) {
					const file = match[1];
					const content = match[2].trim();
					todos.push({ file, line, content });
				}
			}

			// Build markdown output
			let markdown = `${theme.bold("Outstanding TODOs")}\n\n`;
			markdown += `Found ${todos.length} TODO${todos.length === 1 ? "" : "s"}:\n\n`;

			// Group by file
			const byFile = new Map<string, typeof todos>();
			for (const todo of todos) {
				if (!byFile.has(todo.file)) {
					byFile.set(todo.file, []);
				}
				byFile.get(todo.file)!.push(todo);
			}

			for (const [file, fileTodos] of byFile) {
				markdown += `**${file}** (${fileTodos.length})\n`;
				for (const todo of fileTodos) {
					markdown += `- \`${todo.content}\`\n`;
				}
				markdown += "\n";
			}

			this.chatContainer.addChild(new Spacer(1));
			this.chatContainer.addChild(new DynamicBorder());
			this.chatContainer.addChild(new Markdown(markdown.trim(), 1, 1, this.getMarkdownThemeWithSettings()));
			this.chatContainer.addChild(new DynamicBorder());
			this.ui.requestRender();
		} catch (error) {
			this.showError(`Failed to search for TODOs: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
