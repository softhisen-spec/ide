/**
 * Antigravity IDE - Pro Edition
 * Logic extracted and updated to match old/old.html structure
 */

const Toast = {
    show(message, type = 'info') {
        const container = document.getElementById('toastContainer');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;

        let icon = 'info';
        if (type === 'error') icon = 'alert-circle';
        if (type === 'success') icon = 'check-circle';

        toast.innerHTML = `<i data-lucide="${icon}"></i> <span>${message}</span>`;
        container.appendChild(toast);
        lucide.createIcons({ root: toast });

        setTimeout(() => {
            toast.classList.add('fade-out');
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }
};

class FileDB {
    constructor() { this.dbName = 'IDE_DB_PRO'; this.db = null; }
    async init() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(this.dbName, 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains('files')) {
                    db.createObjectStore('files', { keyPath: 'id' });
                }
            };
            req.onsuccess = (e) => { this.db = e.target.result; resolve(); };
            req.onerror = (e) => { console.error("DB Init Error:", e); reject(e); };
        });
    }
    async save(file) {
        if (!this.db) return;
        try {
            const tx = this.db.transaction('files', 'readwrite');
            tx.objectStore('files').put(file);
            return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
        } catch (e) { console.error("Save error", e); }
    }
    async delete(id) {
        if (!this.db) return;
        try {
            const tx = this.db.transaction('files', 'readwrite');
            tx.objectStore('files').delete(id);
            return new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = rej; });
        } catch (e) { console.error("Delete error", e); }
    }
    async getAll() {
        if (!this.db) return [];
        try {
            return new Promise((res, rej) => {
                const tx = this.db.transaction('files');
                const store = tx.objectStore('files');
                const req = store.getAll();
                req.onsuccess = e => res(e.target.result);
                req.onerror = e => rej(e);
            });
        } catch (e) { console.error("GetAll error", e); return []; }
    }
}

class IDE {
    constructor() {
        this.files = new Map();
        this.expandedFolders = new Set(['root']);
        this.openTabs = [];
        this.activeFileId = null;
        this.db = new FileDB();
        this.editor = null;
        this.draggedId = null;
        this.saveTimeout = null;
        this.mediaExtensions = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico', 'mp3', 'wav', 'ogg', 'mp4', 'webm', 'ogg', 'pdf', 'ttf', 'otf', 'woff', 'woff2'];
        this.imageExtensions = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'ico'];
        this.fontExtensions = ['ttf', 'otf', 'woff', 'woff2'];
        this.isPreviewFull = false;
        this.settings = JSON.parse(localStorage.getItem('ide_settings_pro_v2')) || {
            theme: 'vs-dark',
            fontSize: 14,
            tabSize: 4,
            wordWrap: 'on',
            minimap: false,
            lineNumbers: true
        };
        this.init();
    }

    async init() {
        try {
            await this.db.init();
            const savedFiles = await this.db.getAll();
            savedFiles.forEach(f => this.files.set(f.id, f));
        } catch (e) {
            Toast.show("Failed to load local database.", "error");
        }

        const scriptEnd = "<\/script>";

        if (this.files.size === 0) {
            const defaultHtml = `<!DOCTYPE html>\n<html lang="en">\n<head>\n <meta charset="UTF-8">\n <title>Document</title>\n <link rel="stylesheet" href="style.css">\n</head>\n<body>\n <h1>Welcome to Pro IDE</h1>\n <button id="btn">Click Me</button>\n <script src="main.js">${scriptEnd}\n</body>\n</html>`;
            this.addFile('index.html', defaultHtml);
            this.addFile('style.css', 'body {\n font-family: sans-serif;\n background: #f0f0f0;\n text-align: center;\n padding-top: 50px;\n}\nbutton {\n padding: 10px 20px;\n background: #007acc;\n color: white;\n border: none;\n border-radius: 4px;\n cursor: pointer;\n}');
            this.addFile('main.js', 'document.getElementById("btn").addEventListener("click", () => {\n alert("Hello from JavaScript!");\n});');
        }

        this.initMonaco();
    }

    initMonaco() {
        require.config({ paths: { 'vs': 'https://cdn.jsdelivr.net/npm/monaco-editor@0.45.0/min/vs' } });
        require(['vs/editor/editor.main'], () => {
            const loader = document.getElementById('editorLoading');
            if (loader) loader.style.display = 'none';

            this.editor = monaco.editor.create(document.getElementById('editor'), {
                theme: this.settings.theme,
                automaticLayout: true,
                fontSize: this.settings.fontSize,
                tabSize: this.settings.tabSize,
                wordWrap: this.settings.wordWrap,
                minimap: { enabled: this.settings.minimap },
                lineNumbers: this.settings.lineNumbers ? 'on' : 'off'
            });

            this.editor.onDidChangeModelContent(() => {
                if (this.activeFileId) {
                    const f = this.files.get(this.activeFileId);
                    if (f && !this.isImage(f.name)) {
                        f.content = this.editor.getValue();
                        clearTimeout(this.saveTimeout);
                        this.saveTimeout = setTimeout(() => {
                            this.db.save(f);
                        }, 500);
                    }
                }
            });

            this.renderFileTree();
            this.updateEditorVisibility();
            lucide.createIcons();

            const first = Array.from(this.files.values()).find(f => f.type === 'file' && f.name.endsWith('.html'));
            if (first) this.openFile(first.id);
        });
    }

    isMedia(filename) {
        const ext = filename.split('.').pop().toLowerCase();
        return this.mediaExtensions.includes(ext);
    }
    isImage(filename) {
        const ext = filename.split('.').pop().toLowerCase();
        return this.imageExtensions.includes(ext);
    }

    showPrompt(title, message, defaultValue, isConfirmOnly = false) {
        return new Promise((resolve) => {
            const modal = document.getElementById('promptModal');
            const input = document.getElementById('promptInput');
            document.getElementById('promptTitle').innerText = title;
            document.getElementById('promptMessage').innerText = message;

            input.value = defaultValue || '';
            input.style.display = isConfirmOnly ? 'none' : 'block';
            modal.style.display = 'flex';

            if (!isConfirmOnly) {
                setTimeout(() => {
                    input.focus();
                    input.select();
                }, 50);
            }

            const confirmBtn = document.getElementById('promptConfirmBtn');
            const cancelBtn = document.getElementById('promptCancelBtn');

            const cleanup = () => {
                modal.style.display = 'none';
                confirmBtn.onclick = null;
                cancelBtn.onclick = null;
                input.onkeydown = null;
            };

            const handleConfirm = () => {
                const val = isConfirmOnly ? true : input.value.trim();
                cleanup(); resolve(val);
            };

            confirmBtn.onclick = handleConfirm;
            cancelBtn.onclick = () => { cleanup(); resolve(null); };

            input.onkeydown = (e) => {
                if (e.key === 'Enter') handleConfirm();
                if (e.key === 'Escape') { cleanup(); resolve(null); }
            };
        });
    }

    closePrompt() { document.getElementById('promptModal').style.display = 'none'; }

    addFile(name, content = '', parentId = null) {
        const id = 'f_' + Date.now() + Math.random().toString(36).substr(2, 9);
        const f = { id, name, content, parentId, type: 'file' };
        this.files.set(id, f);
        this.db.save(f);
        return id;
    }

    addFolder(name, parentId = null) {
        const id = 'dir_' + Date.now() + Math.random().toString(36).substr(2, 9);
        const f = { id, name, parentId, type: 'folder' };
        this.files.set(id, f);
        this.db.save(f);
        return id;
    }

    getFullPath(id) {
        const item = this.files.get(id);
        if (!item) return '';
        let path = item.name;
        let curr = item;
        while (curr.parentId) {
            curr = this.files.get(curr.parentId);
            if (curr) path = curr.name + '/' + path;
            else break;
        }
        return path;
    }

    async createNewFile() {
        const name = await this.showPrompt("New File", "Enter file name:", "index.html");
        if (name) {
            const id = this.addFile(name);
            this.renderFileTree();
            this.openFile(id);
        }
    }

    async createNewFolder() {
        const name = await this.showPrompt("New Folder", "Enter folder name:", "src");
        if (name) {
            this.addFolder(name);
            this.renderFileTree();
        }
    }

    async duplicateItem(id, event) {
        if (event) event.stopPropagation();
        const item = this.files.get(id);
        if (!item || item.type === 'folder') return;
        const newName = "copy_" + item.name;
        this.addFile(newName, item.content, item.parentId);
        this.renderFileTree();
        Toast.show(`Duplicated ${item.name}`, "success");
    }

    async renameItem(id, event) {
        if (event) event.stopPropagation();
        const item = this.files.get(id);
        if (!item) return;

        const newName = await this.showPrompt("Rename", "Enter new name:", item.name);
        if (newName && newName !== item.name) {
            item.name = newName;
            await this.db.save(item);

            if (this.openTabs.includes(id)) {
                const model = monaco.editor.getModels().find(m => m.uri.toString() === `file:///${id}`);
                if (model) {
                    const ext = newName.split('.').pop().toLowerCase();
                    const langMap = { js: 'javascript', html: 'html', css: 'css', json: 'json', md: 'markdown', py: 'python', ts: 'typescript' };
                    monaco.editor.setModelLanguage(model, langMap[ext] || 'plaintext');
                }
            }

            this.renderFileTree();
            this.renderTabs();
        }
    }

    async deleteItem(id, event) {
        if (event) event.stopPropagation();
        const item = this.files.get(id);
        if (!item) return;

        const confirmed = await this.showPrompt("Delete", `Are you sure you want to delete '${item.name}'?`, "", true);
        if (!confirmed) return;

        const toDelete = [id];
        const collectChildren = (pid) => {
            this.files.forEach(f => {
                if (f.parentId === pid) {
                    toDelete.push(f.id);
                    if (f.type === 'folder') collectChildren(f.id);
                }
            });
        };
        if (item.type === 'folder') collectChildren(id);

        for (const dId of toDelete) {
            await this.db.delete(dId);
            this.files.delete(dId);

            const tabIndex = this.openTabs.indexOf(dId);
            if (tabIndex > -1) {
                this.openTabs.splice(tabIndex, 1);
                if (this.activeFileId === dId) {
                    this.activeFileId = this.openTabs.length > 0 ? this.openTabs[this.openTabs.length - 1] : null;
                }
            }

            if (this.editor) {
                const model = monaco.editor.getModels().find(m => m.uri.toString() === `file:///${dId}`);
                if (model) model.dispose();
            }
        }

        this.renderFileTree();
        this.renderTabs();
        if (this.activeFileId) this.openFile(this.activeFileId);
        else this.updateEditorVisibility();

        Toast.show("Deleted successfully", "success");
    }

    handleDragStart(e, id) {
        this.draggedId = id;
        e.dataTransfer.setData('text/plain', id);
        e.dataTransfer.effectAllowed = 'move';
    }

    handleDragOver(e, targetId) {
        e.preventDefault();
        const target = this.files.get(targetId);
        if (target && target.type === 'folder' && targetId !== this.draggedId) {
            e.currentTarget.classList.add('drag-over');
        }
    }

    handleDragLeave(e) { e.currentTarget.classList.remove('drag-over'); }

    async handleDrop(e, targetId) {
        e.preventDefault();
        e.currentTarget.classList.remove('drag-over');
        const draggedId = e.dataTransfer.getData('text/plain');
        if (!draggedId || draggedId === targetId) return;

        const item = this.files.get(draggedId);
        const target = this.files.get(targetId);
        if (!item) return;

        if (item.type === 'folder') {
            let curr = target;
            while (curr) {
                if (curr.id === draggedId) {
                    Toast.show("Cannot move folder into itself.", "error");
                    return;
                }
                curr = this.files.get(curr.parentId);
            }
        }

        if (target && target.type === 'folder') {
            item.parentId = targetId;
        } else if (!target) {
            item.parentId = null;
        } else {
            item.parentId = target.parentId;
        }

        await this.db.save(item);
        this.renderFileTree();
    }

    handleTreeRootDrop(e) {
        if (e.target.id === 'fileTree') {
            const id = e.dataTransfer.getData('text/plain');
            const item = this.files.get(id);
            if (item) {
                item.parentId = null;
                this.db.save(item);
                this.renderFileTree();
            }
        }
    }

    async importLocalFiles(input) {
        const files = Array.from(input.files);
        if (files.length === 0) return;

        const folderMap = new Map();

        for (const file of files) {
            const reader = new FileReader();
            const isImg = this.isMedia(file.name);
            const relPath = file.webkitRelativePath || file.name;
            const parts = relPath.split('/').filter(p => p);

            reader.onload = async (e) => {
                let parentId = null;
                if (parts.length > 1) {
                    let currentPath = "";
                    for (let i = 0; i < parts.length - 1; i++) {
                        currentPath += (currentPath ? "/" : "") + parts[i];
                        if (!folderMap.has(currentPath)) {
                            const fid = this.addFolder(parts[i], parentId);
                            folderMap.set(currentPath, fid);
                            parentId = fid;
                        } else {
                            parentId = folderMap.get(currentPath);
                        }
                    }
                }
                this.addFile(parts[parts.length - 1], e.target.result, parentId);
                this.renderFileTree();
            };

            if (isImg) reader.readAsDataURL(file);
            else reader.readAsText(file);
        }
        input.value = '';
        Toast.show(`Imported ${files.length} file(s)`, "success");
    }

    async importZip(input) {
        const file = input.files[0];
        if (!file) return;

        try {
            const zip = await JSZip.loadAsync(file);
            const folderPathMap = new Map();
            const entries = Object.keys(zip.files).sort();

            for (const path of entries) {
                const zipEntry = zip.files[path];
                const parts = path.split('/').filter(p => p);
                if (parts.length === 0) continue;

                const name = parts[parts.length - 1];
                const parentPath = parts.slice(0, -1).join('/');
                const parentId = parentPath ? folderPathMap.get(parentPath) : null;

                if (zipEntry.dir) {
                    const folderId = this.addFolder(name, parentId);
                    folderPathMap.set(path.replace(/\/$/, ''), folderId);
                } else {
                    const isImg = this.isMedia(name);
                    if (isImg) {
                        const base64 = await zipEntry.async('base64');
                        const ext = name.split('.').pop().toLowerCase();
                        const mime = ext === 'svg' ? 'image/svg+xml' : `image/${ext}`;
                        this.addFile(name, `data:${mime};base64,${base64}`, parentId);
                    } else {
                        const content = await zipEntry.async('string');
                        this.addFile(name, content, parentId);
                    }
                }
            }
            this.renderFileTree();
            Toast.show("ZIP extracted successfully", "success");
        } catch (err) {
            Toast.show("Failed to read ZIP file", "error");
        }
        input.value = '';
    }

    renderFileTree() {
        const tree = document.getElementById('fileTree');
        if (!tree) return;
        tree.innerHTML = '';

        const build = (parentId, depth = 0) => {
            const list = Array.from(this.files.values())
                .filter(f => f.parentId === parentId)
                .sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'folder' ? -1 : 1);

            list.forEach(item => {
                const row = document.createElement('div');
                row.className = `tree-row ${this.activeFileId === item.id ? 'active' : ''}`;
                row.style.paddingLeft = `${16 + (depth * 15)}px`;
                row.draggable = true;

                row.ondragstart = (e) => this.handleDragStart(e, item.id);
                row.ondragover = (e) => this.handleDragOver(e, item.id);
                row.ondragleave = (e) => this.handleDragLeave(e);
                row.ondrop = (e) => this.handleDrop(e, item.id);

                let iconName = 'file';
                let iconClass = '';

                if (item.type === 'folder') {
                    iconName = this.expandedFolders.has(item.id) ? 'folder-open' : 'folder';
                    iconClass = 'folder-icon';
                } else {
                    if (this.isMedia(item.name)) iconName = 'image';
                    else if (item.name.endsWith('.html')) { iconName = 'file-code'; iconClass = 'html-icon'; }
                    else if (item.name.endsWith('.css')) { iconName = 'file-type-2'; iconClass = 'css-icon'; }
                    else if (item.name.endsWith('.js') || item.name.endsWith('.ts')) { iconName = 'file-json-2'; iconClass = 'js-icon'; }
                    else if (item.name.endsWith('.json')) iconName = 'brackets';
                    else iconName = 'file-text';
                }

                row.innerHTML = `
<i data-lucide="${iconName}" class="${iconClass}"></i>
<span style="margin-left:6px; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${item.name}</span>
<div class="file-actions">
${item.type === 'folder' ? `<button class="file-action-btn" onclick="ide.addChildTo('${item.id}', event)" title="New inside"><i data-lucide="plus"></i></button>` : `<button class="file-action-btn" onclick="ide.duplicateItem('${item.id}', event)" title="Duplicate"><i data-lucide="copy"></i></button>`}
<button class="file-action-btn" onclick="ide.renameItem('${item.id}', event)" title="Rename"><i data-lucide="edit-2"></i></button>
<button class="file-action-btn" onclick="ide.deleteItem('${item.id}', event)" title="Delete"><i data-lucide="trash-2"></i></button>
</div>
`;


                row.oncontextmenu = (e) => {
                    e.preventDefault();
                    const cm = document.getElementById('contextMenu');
                    cm.style.display = 'block';
                    cm.style.left = e.pageX + 'px';
                    cm.style.top = e.pageY + 'px';

                    document.getElementById('cmDuplicateBtn').onclick = () => { ide.duplicateItem(item.id); cm.style.display = 'none'; };
                    document.getElementById('cmRenameBtn').onclick = () => { ide.renameItem(item.id); cm.style.display = 'none'; };
                    document.getElementById('cmDeleteBtn').onclick = () => { ide.deleteItem(item.id); cm.style.display = 'none'; };
                    document.getElementById('cmCopyContentBtn').onclick = () => {
                        if (item.type === 'file') {
                            navigator.clipboard.writeText(item.content);
                            Toast.show("Content copied to clipboard", "success");
                        }
                        cm.style.display = 'none';
                    };
                    document.getElementById('cmExportBtn').onclick = () => { ide.exportSingleFile(item.id); cm.style.display = 'none'; };
                };

                row.onclick = (e) => {
                    e.preventDefault();
                    if (item.type === 'folder') {
                        if (this.expandedFolders.has(item.id)) this.expandedFolders.delete(item.id);
                        else this.expandedFolders.add(item.id);
                        this.renderFileTree();
                    } else {
                        this.openFile(item.id);
                    }
                };

                tree.appendChild(row);

                if (item.type === 'folder' && this.expandedFolders.has(item.id)) {
                    build(item.id, depth + 1);
                }
            });
        };

        build(null);
        lucide.createIcons();
    }

    async addChildTo(pid, e) {
        e.stopPropagation();
        const name = await this.showPrompt("New File", "Inside folder:", "index.js");
        if (name) {
            const id = this.addFile(name, '', pid);
            this.expandedFolders.add(pid);
            this.renderFileTree();
            this.openFile(id);
        }
    }

    openFile(id) {
        const f = this.files.get(id);
        if (!f || f.type !== 'file') return;

        if (!this.openTabs.includes(id)) {
            this.openTabs.push(id);
        }
        this.activeFileId = id;


        const isImg = this.isMedia(f.name);
        const mediaPanel = document.getElementById('mediaPreview');
        const editorEl = document.getElementById('editor');
        const controls = document.getElementById('editorControls');

        this.updateEditorVisibility();

        if (isImg) {
            mediaPanel.style.display = 'flex';
            editorEl.style.display = 'none';
            controls.style.display = 'none';

            const container = document.getElementById('mediaContainer');
            container.innerHTML = '';
            const ext = f.name.split('.').pop().toLowerCase();

            let mediaEl = null;

            if (['mp3', 'wav', 'ogg'].includes(ext)) {
                mediaEl = document.createElement('audio');
                mediaEl.controls = true;
                mediaEl.src = f.content;
            } else if (['mp4', 'webm'].includes(ext)) {
                mediaEl = document.createElement('video');
                mediaEl.controls = true;
                mediaEl.src = f.content;
            } else if (ext === 'pdf') {
                mediaEl = document.createElement('iframe');
                mediaEl.src = f.content;
                mediaEl.style.width = '80vw';
                mediaEl.style.height = '80vh';
                mediaEl.style.background = 'white';
            } else if (this.fontExtensions.includes(ext)) {
                const fontName = 'custom_font_' + id;
                const style = document.createElement('style');
                style.innerHTML = `@font-face { font-family: "${fontName}"; src: url("${f.content}"); }`;
                container.appendChild(style);
                mediaEl = document.createElement('div');
                mediaEl.style.color = 'white';
                mediaEl.style.fontSize = '24px';
                mediaEl.style.fontFamily = `"${fontName}", sans-serif`;
                mediaEl.style.padding = '40px';
                mediaEl.style.background = '#252526';
                mediaEl.style.borderRadius = '8px';
                mediaEl.style.maxWidth = '800px';
                mediaEl.style.textAlign = 'center';
                mediaEl.innerHTML = `
                    <div style="font-size: 12px; color: #888; margin-bottom: 20px;">FONT PREVIEW: ${f.name}</div>
                    <div style="margin-bottom: 10px;">The quick brown fox jumps over the lazy dog.</div>
                    <div style="font-size: 48px; margin-bottom: 10px;">Aa Bb Cc 123</div>
                `;
            } else {
                mediaEl = document.createElement('img');
                mediaEl.src = f.content;
            }
            container.appendChild(mediaEl);
            const info = document.getElementById('mediaInfo');
            if (info) info.innerText = `Media: ${f.name}`;
        } else {
            mediaPanel.style.display = 'none';
            editorEl.style.display = 'block';
            controls.style.display = 'flex';

            if (this.editor) {
                let model = monaco.editor.getModels().find(m => m.uri.toString() === `file:///${f.id}`);
                if (!model) {
                    const ext = f.name.split('.').pop().toLowerCase();
                    const langMap = { js: 'javascript', html: 'html', css: 'css', json: 'json', md: 'markdown', py: 'python', ts: 'typescript' };
                    const lang = langMap[ext] || 'plaintext';
                    model = monaco.editor.createModel(f.content, lang, monaco.Uri.parse(`file:///${f.id}`));
                }
                this.editor.setModel(model);
            }
            document.getElementById('langLabel').innerText = f.name.split('.').pop().toUpperCase() || 'TEXT';
            if (document.getElementById('fileInfoLabel')) {
                const size = f.content ? (f.content.length / 1024).toFixed(1) + ' KB' : '0 KB';
                document.getElementById('fileInfoLabel').innerText = `${size} | ${this.getFullPath(f.id)}`;
            }
        }
        this.renderFileTree();
        this.renderTabs();
    }

    closeTab(id, event) {
        if (event) event.stopPropagation();
        const index = this.openTabs.indexOf(id);
        if (index > -1) {
            this.openTabs.splice(index, 1);
            if (this.activeFileId === id) {
                if (this.openTabs.length > 0) this.openFile(this.openTabs[Math.max(0, index - 1)]);
                else {
                    this.activeFileId = null;
                    this.updateEditorVisibility();
                    this.renderFileTree();
                    this.renderTabs();
                }
            } else this.renderTabs();
        }
    }

    closeAllTabs() {
        this.openTabs = [];
        this.activeFileId = null;
        monaco.editor.getModels().forEach(m => m.dispose());
        this.updateEditorVisibility();
        this.renderFileTree();
        this.renderTabs();
        Toast.show("Closed all tabs", "info");
    }

    updateEditorVisibility() {
        const emptyState = document.getElementById('emptyState');
        const controls = document.getElementById('editorControls');
        const media = document.getElementById('mediaPreview');
        const editor = document.getElementById('editor');

        if (!this.activeFileId || this.openTabs.length === 0) {
            if (emptyState) emptyState.style.display = 'flex';
            if (controls) controls.style.display = 'none';
            if (media) media.style.display = 'none';
            if (editor) editor.style.display = 'none';
            document.getElementById('langLabel').innerText = 'Ready';
        } else if (emptyState) {
            emptyState.style.display = 'none';
        }
    }

    renderTabs() {
        const container = document.getElementById('tabsContainer');
        if (!container) return;
        container.innerHTML = '';
        this.openTabs.forEach(id => {
            const f = this.files.get(id);
            if (!f) return;
            const tab = document.createElement('div');
            tab.className = `tab ${this.activeFileId === id ? 'active' : ''}`;
            tab.innerHTML = `<span>${f.name}</span><button class="tab-close" onclick="ide.closeTab('${id}', event)"><i data-lucide="x"></i></button>`;
            tab.onclick = () => this.openFile(id);
            container.appendChild(tab);
        });
        lucide.createIcons();
    }

    runCurrent(mode) {
        const current = this.files.get(this.activeFileId);
        if (!current) return;
        if (this.isMedia(current.name)) { Toast.show("Cannot preview raw media. Select an HTML file.", "error"); return; }

        const scriptEnd = "<\/script>";
        const consoleOverride = `<script>
    (function(){
        const oldLog = console.log;
        const oldError = console.error;
        const oldWarn = console.warn;
        function sendToParent(type, args) {
            window.parent.postMessage({
                source: 'ide-preview',
                type: type,
                args: Array.from(args).map(a => {
                    try { return typeof a === 'object' ? JSON.stringify(a) : String(a); }
                    catch(e) { return String(a); }
                }).join(' ')
            }, '*');
        }
        console.log = function() { oldLog.apply(console, arguments); sendToParent('log', arguments); };
        console.error = function() { oldError.apply(console, arguments); sendToParent('error', arguments); };
        console.warn = function() { oldWarn.apply(console, arguments); sendToParent('warn', arguments); };
        window.onerror = function(msg, url, lineNo, columnNo, error) {
            sendToParent('error', [msg + ' (Line: ' + lineNo + ')']);
            return false;
        };
    })();
` + scriptEnd;

        const projectFiles = {};
        this.files.forEach(f => { if (f.type === 'file') projectFiles[this.getFullPath(f.id)] = f; });

        const resolveRelative = (base, rel) => {
            if (rel.startsWith('http') || rel.startsWith('data:') || rel.startsWith('blob:')) return rel;
            const relParts = rel.split('/').filter(p => p);
            let baseParts = [];
            if (rel.startsWith('/')) baseParts = [];
            else { baseParts = base.split('/').filter(p => p); baseParts.pop(); }
            for (const p of relParts) {
                if (p === '.') continue;
                if (p === '..') baseParts.pop();
                else baseParts.push(p);
            }
            return baseParts.join('/');
        };

        const blobUrls = new Map();
        const dataUrls = new Map();

        const getFileBlobUrl = (id) => {
            if (blobUrls.has(id)) return blobUrls.get(id);
            const file = this.files.get(id);
            const path = this.getFullPath(id);
            let content = file.content;
            if (file.name.endsWith('.html') || file.name.endsWith('.css') || file.name.endsWith('.js')) {
                content = content.replace(/\b(src|href|data|poster|srcset)=["']([^"']+)["']/gi, (match, attr, rel) => {
                    const abs = resolveRelative(path, rel);
                    if (projectFiles[abs]) return `${attr}="${getFileBlobUrl(projectFiles[abs].id)}"`;
                    return match;
                });
                content = content.replace(/url\(["']?([^"'\)]+)["']?\)/gi, (match, rel) => {
                    const abs = resolveRelative(path, rel);
                    if (projectFiles[abs]) return `url("${getFileBlobUrl(projectFiles[abs].id)}")`;
                    return match;
                });
            }
            let blob;
            if (this.isMedia(file.name) && typeof content === 'string' && content.startsWith('data:')) {
                const parts = content.split(',');
                const byteString = atob(parts[1]);
                const mimeString = parts[0].split(':')[1].split(';')[0];
                const ab = new ArrayBuffer(byteString.length);
                const ia = new Uint8Array(ab);
                for (let i = 0; i < byteString.length; i++) ia[i] = byteString.charCodeAt(i);
                blob = new Blob([ab], { type: mimeString });
            } else {
                const type = file.name.endsWith('.html') ? 'text/html' : file.name.endsWith('.css') ? 'text/css' : file.name.endsWith('.js') ? 'application/javascript' : 'text/plain';
                blob = new Blob([content], { type });
            }
            const url = URL.createObjectURL(blob);
            blobUrls.set(id, url);
            return url;
        };

        const getFileDataUrl = (id) => {
            if (dataUrls.has(id)) return dataUrls.get(id);
            const file = this.files.get(id);
            const path = this.getFullPath(id);
            let content = file.content;
            if (this.isMedia(file.name) && typeof content === 'string' && content.startsWith('data:')) return content;
            if (file.name.endsWith('.html') || file.name.endsWith('.css') || file.name.endsWith('.js')) {
                content = content.replace(/\b(src|href|data|poster|srcset)=["']([^"']+)["']/gi, (match, attr, rel) => {
                    const abs = resolveRelative(path, rel);
                    if (projectFiles[abs]) return `${attr}="${getFileDataUrl(projectFiles[abs].id)}"`;
                    return match;
                });
                content = content.replace(/url\(["']?([^"'\)]+)["']?\)/gi, (match, rel) => {
                    const abs = resolveRelative(path, rel);
                    if (projectFiles[abs]) return `url("${getFileDataUrl(projectFiles[abs].id)}")`;
                    return match;
                });
            }
            const type = file.name.endsWith('.html') ? 'text/html' : file.name.endsWith('.css') ? 'text/css' : file.name.endsWith('.js') ? 'application/javascript' : 'text/plain';
            const dataUrl = `data:${type};base64,${btoa(unescape(encodeURIComponent(content)))}`;
            dataUrls.set(id, dataUrl);
            return dataUrl;
        };

        let finalContent = current.content || '';
        const currentPath = this.getFullPath(current.id);
        if (current.name.endsWith('.html')) {
            finalContent = finalContent.replace(/<base[^>]*>/gi, '');
            finalContent = finalContent.replace(/\b(src|href|data|poster|srcset)=["']([^"']+)["']/gi, (match, attr, rel) => {
                const abs = resolveRelative(currentPath, rel);
                if (projectFiles[abs]) return mode === 'window' ? `${attr}="${getFileDataUrl(projectFiles[abs].id)}"` : `${attr}="${getFileBlobUrl(projectFiles[abs].id)}"`;
                return match;
            });
            finalContent = finalContent.replace(/url\(["']?([^"'\)]+)["']?\)/gi, (match, rel) => {
                const abs = resolveRelative(currentPath, rel);
                if (projectFiles[abs]) return mode === 'window' ? `url("${getFileDataUrl(projectFiles[abs].id)}")` : `url("${getFileBlobUrl(projectFiles[abs].id)}")`;
                return match;
            });
            finalContent = finalContent.replace(/<head>/i, '<head>' + consoleOverride);
            if (!finalContent.toLowerCase().includes('<head>')) finalContent = consoleOverride + finalContent;
        } else if (current.name.endsWith('.js')) {
            finalContent = `<!DOCTYPE html><html><head>${consoleOverride}</head><body><h1>Console Output</h1><script>${current.content}${scriptEnd}</body></html>`;
        } else if (current.name.endsWith('.css')) {
            finalContent = `<!DOCTYPE html><html><head><style>${current.content}</style></head><body><h1>CSS Preview</h1><p>Previewing: ${current.name}</p></body></html>`;
        } else {
            finalContent = `<!DOCTYPE html><html><body style="white-space:pre-wrap; font-family:monospace; background:#1e1e1e; color:#ccc; padding:20px;">${finalContent.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</body></html>`;
        }
        const finalBlob = new Blob([finalContent], { type: 'text/html' });
        const finalUrl = URL.createObjectURL(finalBlob);
        if (mode === 'window') window.open(finalUrl);
        else {
            document.getElementById('previewTitle').innerText = `PREVIEW: ${current.name}`;
            const panel = document.getElementById('previewPanel');
            panel.style.display = 'flex';
            panel.style.width = this.isPreviewFull ? '100%' : '45%';
            document.getElementById('previewIframe').src = finalUrl;
            document.getElementById('previewConsole').style.display = 'block';
            document.getElementById('previewConsole').innerHTML = '<div><i>Console Attached...</i></div>';
        }
    }

    togglePreviewFull() {
        this.isPreviewFull = !this.isPreviewFull;
        const panel = document.getElementById('previewPanel');
        panel.style.width = this.isPreviewFull ? '100%' : '45%';
        Toast.show(this.isPreviewFull ? "Full width mode" : "Side mode", "info");
    }

    closeSidePreview() { document.getElementById('previewPanel').style.display = 'none'; }
    closeSettings() { document.getElementById('settingsModal').style.display = 'none'; }

    toggleSettings() {
        document.getElementById('settingTheme').value = this.settings.theme;
        if (document.getElementById('settingFontSize')) document.getElementById('settingFontSize').value = this.settings.fontSize;
        if (document.getElementById('settingTabSize')) document.getElementById('settingTabSize').value = this.settings.tabSize;
        document.getElementById('settingWordWrap').value = this.settings.wordWrap;
        document.getElementById('settingMinimap').checked = this.settings.minimap;
        document.getElementById('settingLineNumbers').checked = this.settings.lineNumbers;
        document.getElementById('settingsModal').style.display = 'flex';
    }

    saveSettings() {
        this.settings = {
            theme: document.getElementById('settingTheme').value,
            fontSize: parseInt(document.getElementById('settingFontSize')?.value || 14, 10),
            tabSize: parseInt(document.getElementById('settingTabSize')?.value || 4, 10),
            wordWrap: document.getElementById('settingWordWrap').value,
            minimap: document.getElementById('settingMinimap').checked,
            lineNumbers: document.getElementById('settingLineNumbers').checked
        };
        localStorage.setItem('ide_settings_pro_v2', JSON.stringify(this.settings));
        if (this.editor) {
            monaco.editor.setTheme(this.settings.theme);
            this.editor.updateOptions({
                fontSize: this.settings.fontSize || 14,
                tabSize: this.settings.tabSize || 4,
                wordWrap: this.settings.wordWrap,
                minimap: { enabled: this.settings.minimap },
                lineNumbers: this.settings.lineNumbers ? 'on' : 'off'
            });
        }
        this.closeSettings();
        Toast.show("Settings saved", "success");
    }

    async exportZip() {
        if (this.files.size === 0) return Toast.show("Nothing to export", "error");
        Toast.show("Generating ZIP...", "info");
        const zip = new JSZip();
        this.files.forEach(item => {
            const path = this.getFullPath(item.id);
            if (item.type === 'folder') zip.folder(path);
            else if (this.isMedia(item.name) && item.content.startsWith('data:')) zip.file(path, item.content.split(',')[1], { base64: true });
            else zip.file(path, item.content || '');
        });
        const content = await zip.generateAsync({ type: 'blob' });
        const url = URL.createObjectURL(content);
        const a = document.createElement('a');
        a.href = url; a.download = 'ide_project.zip'; a.click();
        URL.revokeObjectURL(url);
        Toast.show("ZIP exported successfully", "success");
    }

    exportSingleFile(id) {
        const item = this.files.get(id);
        if (!item) return;
        if (item.type === 'folder') return Toast.show('Cannot export folder this way', 'error');
        const content = item.content || '';
        const blob = new Blob([content], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = item.name; a.click();
        URL.revokeObjectURL(url);
    }

    handleSearch() {
        const query = document.getElementById('fileSearchInput').value.toLowerCase();
        const tree = document.getElementById('fileTree');
        tree.querySelectorAll('.tree-row').forEach(row => {
            const span = row.querySelector('span');
            row.style.display = span.innerText.toLowerCase().includes(query) ? 'flex' : 'none';
        });
    }

    openIDEPopout() {
        const html = `<!DOCTYPE html><html><head>${document.head.innerHTML}</head><body>${document.body.innerHTML}</body></html>`;
        const blob = new Blob([html], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        window.open(url);
    }
}

window.addEventListener('message', (e) => {
    if (e.data && e.data.source === 'ide-preview') {
        const consoleEl = document.getElementById('previewConsole');
        if (consoleEl) {
            const row = document.createElement('div');
            row.style.marginBottom = '2px';
            if (e.data.type === 'error') row.style.color = '#f48771';
            row.innerText = '> ' + e.data.args;
            consoleEl.appendChild(row);
            consoleEl.scrollTop = consoleEl.scrollHeight;
        }
    }
});

const ide = new IDE();
document.addEventListener('click', () => { document.getElementById('contextMenu').style.display = 'none'; });
window.addEventListener('DOMContentLoaded', () => { lucide.createIcons(); });
setTimeout(() => { lucide.createIcons(); }, 1000); // Fail-safe for slow loads

