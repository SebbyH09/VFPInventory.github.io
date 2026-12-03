document.addEventListener('DOMContentLoaded', function() {
    initializeConsumeTable();
    setupSearchFunctionality();
    setupAddItemsButton();
    setupConsumeButton();
    setupMobileTabs();
    });

let selectedItems = new Map();

function initializeConsumeTable() {
    const table = document.getElementById('inventoryTable');
    if (!table) return;

    const checkboxes = table.querySelectorAll('.item-checkbox');
    checkboxes.forEach(checkbox => {
        checkbox.addEventListener('change', handleCheckboxChange);
    });

    const rows = table.querySelectorAll('tbody tr');
    rows.forEach(row => {
        row.addEventListener('click', function(event) {
            if (event.target.classList.contains('item-checkbox')) return;
            const checkbox = row.querySelector('.item-checkbox');
            if (!checkbox) return;
            checkbox.checked = !checkbox.checked;
            checkbox.dispatchEvent(new Event('change'));
        });
    });
}

function handleCheckboxChange(event) {
    const checkbox = event.target;
    const row = checkbox.closest('tr');
    const itemId = row.getAttribute('data-item-id');

    if (checkbox.checked) {
        row.classList.add('selected-row');
    } else {
        row.classList.remove('selected-row');
    }
}

function setupSearchFunctionality() {
    const searchBar = document.getElementById('consumeSearchBar');
    const searchButton = document.getElementById('searchButton');
    const clearButton = document.getElementById('clearButton');

    if (!searchBar) return;

    searchButton.addEventListener('click', performSearch);
    searchBar.addEventListener('keypress', function(event) {
        if (event.key === 'Enter') {
            performSearch();
        }
    });

    clearButton.addEventListener('click', clearSearch);
}

// Ranked fuzzy matcher over name/brand/catalog, keyed by a stable row key.
// Built once (rows are static after render). Falls back to substring matching.
let consumeMatcher = null;
let consumeOriginalRows = [];
function ensureConsumeMatcher() {
    if (consumeMatcher) return consumeMatcher;
    if (typeof window.createRankedFuzzyFilter !== 'function') return null;
    const table = document.getElementById('inventoryTable');
    if (!table) return null;
    consumeOriginalRows = Array.from(table.querySelectorAll('tbody tr'));
    const records = consumeOriginalRows.map((row, index) => {
        row.dataset.fuzzyKey = String(index);
        const name = row.querySelector('td:nth-child(1)')?.textContent || '';
        const brand = row.querySelector('td:nth-child(2)')?.textContent || '';
        const catalog = row.querySelector('td:nth-child(3)')?.textContent || '';
        return { key: index, text: name + ' ' + brand + ' ' + catalog };
    });
    consumeMatcher = window.createRankedFuzzyFilter(records);
    return consumeMatcher;
}

function performSearch() {
    const searchBar = document.getElementById('consumeSearchBar');
    const searchTerm = searchBar.value.toLowerCase().trim();
    const table = document.getElementById('inventoryTable');
    const tbody = table.querySelector('tbody');
    const rows = table.querySelectorAll('tbody tr');

    const matcher = searchTerm !== '' ? ensureConsumeMatcher() : null;
    const ranked = matcher ? matcher(searchTerm) : null;

    rows.forEach((row, index) => {
        const key = row.dataset.fuzzyKey !== undefined ? Number(row.dataset.fuzzyKey) : index;
        let matched;
        if (searchTerm === '') {
            matched = true;
        } else if (ranked) {
            matched = ranked.set.has(key);
        } else {
            const itemName = row.querySelector('td:nth-child(1)')?.textContent.toLowerCase() || '';
            const itemBrand = row.querySelector('td:nth-child(2)')?.textContent.toLowerCase() || '';
            const itemCatalog = row.querySelector('td:nth-child(3)')?.textContent.toLowerCase() || '';
            matched = itemName.includes(searchTerm) || itemBrand.includes(searchTerm) || itemCatalog.includes(searchTerm);
        }
        row.style.display = matched ? '' : 'none';
    });

    // Float best matches to the top while searching; restore when cleared.
    if (tbody && consumeOriginalRows.length) {
        if (ranked) {
            const byKey = new Map(consumeOriginalRows.map(r => [Number(r.dataset.fuzzyKey), r]));
            const placed = new Set();
            ranked.order.forEach(k => {
                const row = byKey.get(k);
                if (row && row.style.display !== 'none') { tbody.appendChild(row); placed.add(k); }
            });
            consumeOriginalRows.forEach(row => {
                if (!placed.has(Number(row.dataset.fuzzyKey))) tbody.appendChild(row);
            });
        } else {
            consumeOriginalRows.forEach(row => tbody.appendChild(row));
        }
    }
}

function clearSearch() {
    const searchBar = document.getElementById('consumeSearchBar');
    searchBar.value = '';
    // Show all rows and restore the original order via performSearch's
    // empty-query path.
    performSearch();
}

function setupAddItemsButton() {
    const addItemsBtn = document.getElementById('addItemsBtn');
    if (!addItemsBtn) return;

    addItemsBtn.addEventListener('click', addSelectedItems);
}

function addSelectedItems() {
    const table = document.getElementById('inventoryTable');
    const checkboxes = table.querySelectorAll('.item-checkbox:checked');

    if (checkboxes.length === 0) {
        alert('Please select at least one item to add.');
        return;
    }

    checkboxes.forEach(checkbox => {
        const row = checkbox.closest('tr');
        const itemId = row.getAttribute('data-item-id');
        const itemName = row.getAttribute('data-item-name');
        const itemBrand = row.getAttribute('data-item-brand');
        const itemQuantity = parseInt(row.getAttribute('data-item-quantity'));

        if (!selectedItems.has(itemId)) {
            selectedItems.set(itemId, {
                id: itemId,
                name: itemName,
                brand: itemBrand,
                currentQuantity: itemQuantity,
                consumeQuantity: 1
            });
        }

        checkbox.checked = false;
        row.classList.remove('selected-row');
    });

    renderSelectedItems();

    // Auto-switch to selected items tab on mobile
    const selectedTab = document.querySelector('.mobile-tab[data-tab="selected"]');
    if (selectedTab && window.innerWidth <= 768) {
        selectedTab.click();
    }
}

function renderSelectedItems() {
    const container = document.getElementById('selectedItemsContainer');
    container.innerHTML = '';

    if (selectedItems.size === 0) {
        container.innerHTML = '<p class="empty-message">No items selected. Check items from the left and click "Add Items".</p>';
        return;
    }

    selectedItems.forEach((item, itemId) => {
        const card = createItemCard(item);
        container.appendChild(card);
    });
}

function createItemCard(item) {
    const card = document.createElement('div');
    card.className = 'item-card';
    card.setAttribute('data-item-id', item.id);
    
    card.innerHTML = `
        <div class="item-card-header">
            <div class="item-card-title">${item.name}</div>
            <button class="remove-item-btn" data-item-id="${item.id}">Remove</button>
        </div>
        <div class="item-card-body">
            <div class="item-detail">
                <span class="item-detail-label">Brand:</span>
                <span class="item-detail-value">${item.brand || 'N/A'}</span>
            </div>
            <div class="item-detail">
                <span class="item-detail-label">Current Quantity:</span>
                <span class="item-detail-value">${item.currentQuantity}</span>
            </div>
            <div class="consume-quantity-section">
                <label for="consume-${item.id}">Quantity to Consume:</label>
                <input
                    type="number"
                    data-item-id="${item.id}"
                    class="consume-quantity-input"
                    value="${item.consumeQuantity}"
                    min="1"
                    max="${item.currentQuantity}"
                    >
            </div>
        </div>
    `;

    const removeBtn = card.querySelector('.remove-item-btn');
    removeBtn.addEventListener('click', () => {
        const itemId = removeBtn.dataset.itemId;
        removeItem(itemId);
    });

    const quantityInput = card.querySelector('.consume-quantity-input');
    quantityInput.addEventListener('change', (e) => {
        console.log('Full ID:', e.target.id);
        console.log('Type of ID:', typeof e.target.id);
        console.log('event target', e.target);
        console.log('Dataset:', e.target.dataset);
        console.log('Checking itemId:', e.target.dataset.itemId);
        console.log('Checking with getAttribute:', e.target.getAttribute('data-item-id'));
    
        const itemId = e.target.dataset.itemId;
        const value = e.target.value;
        updateConsumeQuantity(itemId, value);
    })
    return card;
}


function removeItem(itemId) {
    selectedItems.delete(itemId);
    renderSelectedItems();
}

function updateConsumeQuantity(itemId, value) {
    console.log('Looking for itemId:', itemId);
    console.log('Map keys:', Array.from(selectedItems.keys()));
    const item = selectedItems.get(itemId);
    console.log('Found item?', item);
    if (item) {
        const quantity = parseInt(value);
        console.log('Updating item:', itemId, 'from', item.consumeQuantity, 'to', quantity); // ← Add this
        if (quantity > 0 && quantity <= item.currentQuantity) {
            item.consumeQuantity = quantity;
            console.log('Updated! selectedItems now has:', selectedItems.get(itemId)); // ← And this
        } else {
            alert(`Please enter a quantity between 1 and ${item.currentQuantity}`);
            document.getElementById(`consume-${itemId}`).value = item.consumeQuantity;
        }
    }
}

function setupConsumeButton() {
    const consumeBtn = document.getElementById('consumeBtn');
    if (!consumeBtn) return;

    consumeBtn.addEventListener('click', consumeItems);
}

function setupMobileTabs() {
    const tabs = document.querySelectorAll('.mobile-tab');
    const panels = document.querySelectorAll('.consume-layout > [data-panel]');
    if (!tabs.length) return;

    tabs.forEach(tab => {
        tab.addEventListener('click', function() {
            const target = this.dataset.tab;
            tabs.forEach(t => t.classList.remove('active'));
            this.classList.add('active');
            panels.forEach(panel => {
                if (panel.dataset.panel === target) {
                    panel.classList.remove('mobile-hidden');
                } else {
                    panel.classList.add('mobile-hidden');
                }
            });
        });
    });

    // Initialize panel visibility for the active tab on page load
    const activeTab = document.querySelector('.mobile-tab.active');
    if (activeTab) {
        activeTab.click();
    }
}

async function consumeItems() {
    if (selectedItems.size === 0) {
        alert('No items to consume. Please add items first.');
        return;
    }

    const personName = window.NamePicker ? NamePicker.value(document.getElementById('consumePerson')) : '';
    if (personName === null) return;

    const confirmMessage = `Are you sure you want to consume ${selectedItems.size} item(s)` + (personName ? ` as ${personName}?` : '?');
    if (!confirm(confirmMessage)) {
        return;
    }

    const consumedItems = Array.from(selectedItems.values()).map(item => ({
        itemId: item.id,
        quantityConsumed: item.consumeQuantity
    }));

    console.log('About to send to server:', consumedItems);

    try {
        const response = await fetch('/consume', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ consumedItems, personName })
        });

        if (response.ok) {
            const result = await response.json();
            alert(result.message);

            selectedItems.clear();
            renderSelectedItems();

            window.location.reload();
        } else {
            const error = await response.json();
            alert('Failed to consume items: ' + (error.message || 'Unknown error'));
        }
    } catch (error) {
        console.error('Error consuming items:', error);
        alert('Error consuming items. Please try again.');
    }
}
