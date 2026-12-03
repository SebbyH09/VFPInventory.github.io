document.addEventListener('DOMContentLoaded', function() {

    // ===== Toast Helper =====
    function showToast(message, type) {
        var existing = document.querySelector('.settings-toast');
        if (existing) existing.remove();

        var toast = document.createElement('div');
        toast.className = 'settings-toast ' + (type || 'success');
        toast.textContent = message;
        document.body.appendChild(toast);

        requestAnimationFrame(function() {
            toast.classList.add('show');
        });

        setTimeout(function() {
            toast.classList.remove('show');
            setTimeout(function() { toast.remove(); }, 300);
        }, 3000);
    }

    // ===== Category Management =====
    var addCategoryBtn = document.getElementById('addCategoryBtn');
    if (addCategoryBtn) {
        addCategoryBtn.addEventListener('click', function() {
            var name = document.getElementById('newCategoryName').value.trim();
            var value = document.getElementById('newCategoryValue').value.trim();
            if (!name || !value) {
                showToast('Please enter both a display name and value', 'error');
                return;
            }
            addCategoryBtn.disabled = true;
            fetch('/settings/categories', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name, value: value })
            })
            .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
            .then(function(result) {
                if (!result.ok) throw new Error(result.data.message);
                showToast('Category added');
                document.getElementById('newCategoryName').value = '';
                document.getElementById('newCategoryValue').value = '';
                // Add to list
                var list = document.getElementById('categoryList');
                var div = document.createElement('div');
                div.className = 'category-item';
                div.setAttribute('data-value', value);
                div.innerHTML =
                    '<span class="category-name">' + escapeHtml(name) + '</span>' +
                    '<span class="category-value-tag">' + escapeHtml(value) + '</span>' +
                    '<button class="category-remove-btn" data-value="' + escapeHtml(value) + '" title="Remove">' +
                        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
                    '</button>';
                list.appendChild(div);
            })
            .catch(function(err) { showToast(err.message || 'Error adding category', 'error'); })
            .finally(function() { addCategoryBtn.disabled = false; });
        });
    }

    // Category removal (event delegation)
    var categoryList = document.getElementById('categoryList');
    if (categoryList) {
        categoryList.addEventListener('click', function(e) {
            var btn = e.target.closest('.category-remove-btn');
            if (!btn) return;
            var value = btn.getAttribute('data-value');
            if (!confirm('Remove category "' + value + '"?')) return;

            fetch('/settings/categories/' + encodeURIComponent(value), { method: 'DELETE' })
            .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
            .then(function(result) {
                if (!result.ok) throw new Error(result.data.message);
                showToast('Category removed');
                var item = btn.closest('.category-item');
                if (item) item.remove();
            })
            .catch(function(err) { showToast(err.message || 'Error removing category', 'error'); });
        });
    }

    // ===== Timeframe Settings =====
    var saveTimeframesBtn = document.getElementById('saveTimeframesBtn');
    if (saveTimeframesBtn) {
        saveTimeframesBtn.addEventListener('click', function() {
            saveTimeframesBtn.disabled = true;
            saveTimeframesBtn.textContent = 'Saving...';

            var data = {
                defaultCycleCountInterval: parseInt(document.getElementById('defaultCycleCountInterval').value) || 90,
                defaultOrderFrequencyPeriod: parseInt(document.getElementById('defaultOrderFrequencyPeriod').value) || 30,
                recommendationLookbackDays: parseInt(document.getElementById('recommendationLookbackDays').value) || 90,
                leadTimeDays: parseInt(document.getElementById('leadTimeDays').value) || 14
            };

            fetch('/settings/timeframes', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            })
            .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
            .then(function(result) {
                if (!result.ok) throw new Error(result.data.message);
                showToast('Timeframe settings saved');
            })
            .catch(function(err) { showToast(err.message || 'Error saving settings', 'error'); })
            .finally(function() {
                saveTimeframesBtn.disabled = false;
                saveTimeframesBtn.textContent = 'Save Timeframe Settings';
            });
        });
    }

    // ===== Default Values =====
    var saveDefaultsBtn = document.getElementById('saveDefaultsBtn');
    if (saveDefaultsBtn) {
        saveDefaultsBtn.addEventListener('click', function() {
            saveDefaultsBtn.disabled = true;
            saveDefaultsBtn.textContent = 'Saving...';

            var data = {
                defaultMinQuantity: parseInt(document.getElementById('defaultMinQuantity').value) || 0,
                defaultMaxQuantity: parseInt(document.getElementById('defaultMaxQuantity').value) || 0,
                lowStockAlertEnabled: document.getElementById('lowStockAlertEnabled').checked,
                quoteExpiryAlertDays: parseInt(document.getElementById('quoteExpiryAlertDays').value) || 0
            };

            fetch('/settings/timeframes', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            })
            .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
            .then(function(result) {
                if (!result.ok) throw new Error(result.data.message);
                showToast('Default values saved');
            })
            .catch(function(err) { showToast(err.message || 'Error saving defaults', 'error'); })
            .finally(function() {
                saveDefaultsBtn.disabled = false;
                saveDefaultsBtn.textContent = 'Save Default Values';
            });
        });
    }

    // ===== User Management =====
    var addUserBtn = document.getElementById('addUserBtn');
    if (addUserBtn) {
        addUserBtn.addEventListener('click', function() {
            var email = document.getElementById('newUserEmail').value.trim();
            var password = document.getElementById('newUserPassword').value;
            if (!email || !password) {
                showToast('Please enter both email and password', 'error');
                return;
            }
            if (password.length < 8) {
                showToast('Password must be at least 8 characters', 'error');
                return;
            }
            addUserBtn.disabled = true;
            addUserBtn.textContent = 'Adding...';

            fetch('/settings/users', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: email, password: password })
            })
            .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
            .then(function(result) {
                if (!result.ok) throw new Error(result.data.message);
                showToast('User created');
                document.getElementById('newUserEmail').value = '';
                document.getElementById('newUserPassword').value = '';
                // Reload to show new user
                window.location.reload();
            })
            .catch(function(err) { showToast(err.message || 'Error creating user', 'error'); })
            .finally(function() {
                addUserBtn.disabled = false;
                addUserBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> Add User';
            });
        });
    }

    // User removal (event delegation)
    var userList = document.getElementById('userList');
    if (userList) {
        userList.addEventListener('click', function(e) {
            var btn = e.target.closest('.user-remove-btn');
            if (!btn) return;
            var id = btn.getAttribute('data-id');
            if (!confirm('Are you sure you want to remove this user?')) return;

            fetch('/settings/users/' + id, { method: 'DELETE' })
            .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
            .then(function(result) {
                if (!result.ok) throw new Error(result.data.message);
                showToast('User removed');
                var item = btn.closest('.user-item');
                if (item) item.remove();
            })
            .catch(function(err) { showToast(err.message || 'Error removing user', 'error'); });
        });
    }

    // ===== Names =====
    var addPersonBtn = document.getElementById('addPersonBtn');
    var personInput = document.getElementById('newPersonName');
    var peopleList = document.getElementById('peopleList');
    var noPeopleText = document.getElementById('noPeopleText');

    function addPerson() {
        var name = personInput.value.trim();
        if (!name) {
            showToast('Please enter a name', 'error');
            return;
        }
        addPersonBtn.disabled = true;
        fetch('/settings/people', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: name })
        })
        .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
        .then(function(result) {
            if (!result.ok) throw new Error(result.data.message);
            showToast('Name added');
            personInput.value = '';
            var p = result.data.person;
            var div = document.createElement('div');
            div.className = 'person-item';
            div.setAttribute('data-id', p._id);
            div.innerHTML =
                '<span class="user-avatar">' + escapeHtml(p.name.charAt(0).toUpperCase()) + '</span>' +
                '<span class="person-name">' + escapeHtml(p.name) + '</span>' +
                '<button class="person-remove-btn" data-id="' + escapeHtml(String(p._id)) + '" title="Remove name">' +
                    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
                '</button>';
            peopleList.insertBefore(div, noPeopleText);
            if (noPeopleText) noPeopleText.hidden = true;
            // Reload so the new name gets its login-link dropdown
            setTimeout(function() { window.location.reload(); }, 600);
        })
        .catch(function(err) { showToast(err.message || 'Error adding name', 'error'); })
        .finally(function() { addPersonBtn.disabled = false; });
    }

    if (addPersonBtn && personInput) {
        addPersonBtn.addEventListener('click', addPerson);
        personInput.addEventListener('keydown', function(e) {
            if (e.key === 'Enter') { e.preventDefault(); addPerson(); }
        });
    }

    function markLinked(sel) { sel.classList.toggle('is-linked', !!sel.value); }
    document.querySelectorAll('.person-email-select').forEach(markLinked);

    if (peopleList) {
        peopleList.addEventListener('change', function(e) {
            var sel = e.target.closest('.person-email-select');
            if (!sel) return;
            var previous = sel.getAttribute('data-current') || '';
            sel.disabled = true;
            fetch('/settings/people/' + sel.getAttribute('data-id'), {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email: sel.value })
            })
            .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
            .then(function(result) {
                if (!result.ok) throw new Error(result.data.message);
                showToast(result.data.message);
                // Reload so account rows show who they're recorded as
                setTimeout(function() { window.location.reload(); }, 700);
            })
            .catch(function(err) {
                showToast(err.message || 'Error linking name', 'error');
                sel.value = previous;
                markLinked(sel);
            })
            .finally(function() { sel.disabled = false; });
        });
        document.querySelectorAll('.person-email-select').forEach(function(sel) {
            sel.setAttribute('data-current', sel.value);
        });

        peopleList.addEventListener('click', function(e) {
            var btn = e.target.closest('.person-remove-btn');
            if (!btn) return;
            var item = btn.closest('.person-item');
            var name = item ? item.querySelector('.person-name').textContent : 'this name';
            if (!confirm('Remove ' + name + ' from the names list? Past history and orders keep the name.')) return;
            fetch('/settings/people/' + btn.getAttribute('data-id'), { method: 'DELETE' })
            .then(function(res) { return res.json().then(function(d) { return { ok: res.ok, data: d }; }); })
            .then(function(result) {
                if (!result.ok) throw new Error(result.data.message);
                showToast('Name removed');
                if (item) item.remove();
                if (noPeopleText && !peopleList.querySelector('.person-item')) noPeopleText.hidden = false;
            })
            .catch(function(err) { showToast(err.message || 'Error removing name', 'error'); });
        });
    }

    // ===== Utility =====
    function escapeHtml(str) {
        var div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }
});
