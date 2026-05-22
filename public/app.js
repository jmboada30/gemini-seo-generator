document.addEventListener('DOMContentLoaded', () => {
  // --- ELEMENTOS DEL DOM ---
  const tabButtons = document.querySelectorAll('.nav-menu .nav-btn');
  const tabPanels = document.querySelectorAll('.tab-panel');
  const currentTabTitle = document.getElementById('current-tab-title');
  const currentTabDesc = document.getElementById('current-tab-desc');

  // Stats
  const statTotal = document.getElementById('stat-total');
  const statPending = document.getElementById('stat-pending');
  const statProcessed = document.getElementById('stat-processed');
  const statDuplicates = document.getElementById('stat-duplicates');

  // Dashboard Controls
  const btnStartProcess = document.getElementById('btn-start-process');
  const btnStopProcess = document.getElementById('btn-stop-process');
  const processProgressBox = document.getElementById('process-progress-box');
  const progressBarFill = document.getElementById('progress-bar-fill');
  const progressStatusText = document.getElementById('progress-status-text');
  const progressPercentageText = document.getElementById('progress-percentage-text');
  const progressCountsText = document.getElementById('progress-counts-text');

  // Terminal
  const terminalConsole = document.getElementById('terminal-console');
  const btnClearTerminal = document.getElementById('btn-clear-terminal');

  // Explorador
  const explorerInputsList = document.getElementById('explorer-inputs-list');
  const explorerOutputsList = document.getElementById('explorer-outputs-list');

  // Catálogo
  const catalogTabBtns = document.querySelectorAll('.catalog-tab-btn');
  const catalogSearch = document.getElementById('catalog-search');
  const catalogCounter = document.getElementById('catalog-counter');
  const catalogTable = document.getElementById('catalog-table');
  const catalogTbody = document.getElementById('catalog-tbody');

  // Taxonomía
  const btnSaveTaxonomy = document.getElementById('btn-save-taxonomy');
  const taxonomyTextarea = document.getElementById('taxonomy-textarea');
  const taxonomyLineNumbers = document.getElementById('taxonomy-line-numbers');

  // Configuración
  const configForm = document.getElementById('config-form');
  const configApiKey = document.getElementById('config-apikey');
  const btnToggleApiKey = document.getElementById('btn-toggle-apikey');
  const configInputCsv = document.getElementById('config-inputcsv');
  const configOutputCsv = document.getElementById('config-outputcsv');
  const configTaxonomyFile = document.getElementById('config-taxonomyfile');
  const configTrackingFile = document.getElementById('config-trackingfile');
  const configBatchSize = document.getElementById('config-batchsize');
  const configWaitMs = document.getElementById('config-waitms');
  const btnSaveConfig = document.getElementById('btn-save-config');

  // Estado global
  let activeTab = 'dashboard';
  let activeCatalogSubTab = 'pending';
  let catalogData = []; // Caché de datos para filtros rápidos
  let sseSource = null;

  // --- NAVEGACIÓN Y TABS ---
  const tabMetaData = {
    dashboard: {
      title: 'Panel Principal',
      desc: 'Administra, procesa y optimiza el catálogo de productos con Inteligencia Artificial.'
    },
    explorer: {
      title: 'Explorador de Archivos',
      desc: 'Visualiza y gestiona las carpetas del proyecto de forma manual (inputs/ y outputs/).'
    },
    catalog: {
      title: 'Catálogo de Productos',
      desc: 'Previsualiza los productos leídos, generados o descartados por duplicación.'
    },
    taxonomy: {
      title: 'Editor de Taxonomía',
      desc: 'Edita la jerarquía oficial de clasificación de productos farmacéuticos en caliente.'
    },
    config: {
      title: 'Configuración del Entorno',
      desc: 'Ajusta las variables operativas en caliente (archivos, lotes y API key).'
    }
  };

  const switchTab = (tabId) => {
    activeTab = tabId;
    tabButtons.forEach(btn => {
      if (btn.dataset.tab === tabId) btn.classList.add('active');
      else btn.classList.remove('active');
    });

    tabPanels.forEach(panel => {
      if (panel.id === `panel-${tabId}`) panel.classList.add('active');
      else panel.classList.remove('active');
    });

    // Actualizar Títulos de Cabecera
    const meta = tabMetaData[tabId] || { title: tabId, desc: '' };
    currentTabTitle.textContent = meta.title;
    currentTabDesc.textContent = meta.desc;

    // Cargas perezosas específicas de pestañas
    if (tabId === 'explorer') loadFiles();
    if (tabId === 'catalog') loadCatalogSubTab(activeCatalogSubTab);
    if (tabId === 'taxonomy') loadTaxonomy();
    if (tabId === 'config') loadConfig();
  };

  tabButtons.forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // --- SISTEMA DE NOTIFICACIONES TOAST ---
  const showToast = (message, type = 'success') => {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    
    let icon = '✔️';
    if (type === 'warn') icon = '⚠️';
    if (type === 'error') icon = '🚨';

    toast.innerHTML = `<span>${icon}</span> <div>${message}</div>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.animation = 'fade-in 0.3s ease reverse forwards';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  };

  // --- CARGA DE DATOS & ESTADÍSTICAS ---
  const updateDashboardStats = async () => {
    try {
      const [pending, processed, duplicates] = await Promise.all([
        fetch('/api/products/pending').then(r => r.ok ? r.json() : []),
        fetch('/api/products/processed').then(r => r.ok ? r.json() : []),
        fetch('/api/products/duplicates').then(r => r.ok ? r.json() : [])
      ]);

      const countPending = pending.length;
      const countProcessed = processed.length;
      const countDuplicates = duplicates.length;
      const countTotal = countPending + countProcessed + countDuplicates;

      statTotal.textContent = countTotal;
      statPending.textContent = countPending;
      statProcessed.textContent = countProcessed;
      statDuplicates.textContent = countDuplicates;

      // Actualizar dot badge de la cabecera
      const badgeDot = document.querySelector('.badge-dot');
      const badgeText = document.getElementById('ai-status-text');
      if (countPending > 0) {
        badgeDot.style.backgroundColor = '#fbbf24';
        badgeText.textContent = `${countPending} Pendientes`;
      } else {
        badgeDot.style.backgroundColor = '#10b981';
        badgeText.textContent = 'Todo al día';
      }
    } catch (err) {
      console.error('Error cargando estadísticas:', err);
    }
  };

  // --- EXPLORADOR DE ARCHIVOS ---
  const loadFiles = async () => {
    explorerInputsList.innerHTML = '<div class="loading-spinner-box"><div class="spinner"></div></div>';
    explorerOutputsList.innerHTML = '<div class="loading-spinner-box"><div class="spinner"></div></div>';

    try {
      const res = await fetch('/api/files');
      if (!res.ok) throw new Error('Error al listar archivos');
      const data = await res.json();

      const formatSize = (bytes) => {
        if (bytes === 0) return '0 Bytes';
        const k = 1024;
        const sizes = ['Bytes', 'KB', 'MB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
      };

      const formatTime = (isoString) => {
        const d = new Date(isoString);
        return d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      };

      const createFileCard = (file) => {
        const card = document.createElement('div');
        card.className = 'file-card';
        card.innerHTML = `
          <div class="file-meta">
            <span class="file-name">${file.name}</span>
            <span class="file-details">Tamaño: ${formatSize(file.size)} | Modificado: ${formatTime(file.mtime)}</span>
          </div>
          <div class="file-actions">
            <button class="btn-file-action" onclick="window.open('/${file.path}', '_blank')">Ver Raw</button>
          </div>
        `;
        return card;
      };

      explorerInputsList.innerHTML = '';
      if (data.inputs.length === 0) {
        explorerInputsList.innerHTML = '<div class="td-empty">No hay archivos en inputs/</div>';
      } else {
        data.inputs.forEach(f => explorerInputsList.appendChild(createFileCard(f)));
      }

      explorerOutputsList.innerHTML = '';
      if (data.outputs.length === 0) {
        explorerOutputsList.innerHTML = '<div class="td-empty">No hay archivos en outputs/</div>';
      } else {
        data.outputs.forEach(f => explorerOutputsList.appendChild(createFileCard(f)));
      }
    } catch (err) {
      showToast('No se pudo cargar el listado de directorios.', 'error');
      explorerInputsList.innerHTML = '<div class="td-empty">Error de carga</div>';
      explorerOutputsList.innerHTML = '<div class="td-empty">Error de carga</div>';
    }
  };

  // --- CATÁLOGO DE PRODUCTOS (TABLAS & BÚSQUEDA) ---
  const loadCatalogSubTab = async (subTab) => {
    activeCatalogSubTab = subTab;
    catalogTabBtns.forEach(btn => {
      if (btn.dataset.subtab === subTab) btn.classList.add('active');
      else btn.classList.remove('active');
    });

    catalogTbody.innerHTML = '<tr><td colspan="6" class="td-empty"><div class="spinner" style="margin: 0 auto;"></div></td></tr>';
    catalogData = [];

    try {
      let endpoint = '/api/products/pending';
      if (subTab === 'processed') endpoint = '/api/products/processed';
      if (subTab === 'duplicates') endpoint = '/api/products/duplicates';

      const res = await fetch(endpoint);
      if (!res.ok) throw new Error('Error cargando tabla');
      catalogData = await res.json();

      renderCatalogTable(catalogData);
    } catch (err) {
      showToast('Error al leer los datos de productos.', 'error');
      catalogTbody.innerHTML = '<tr><td colspan="6" class="td-empty">Error al cargar productos</td></tr>';
    }
  };

  const renderCatalogTable = (data) => {
    catalogTbody.innerHTML = '';
    
    // Encabezados dinámicos
    const thead = catalogTable.querySelector('thead');
    if (activeCatalogSubTab === 'processed') {
      thead.innerHTML = `
        <tr>
          <th style="width: 120px;">SKU</th>
          <th style="width: 180px;">Nombre</th>
          <th>Descripción Comercial (Optimizado por IA)</th>
          <th style="width: 180px;">Categorización (Taxón)</th>
          <th style="width: 180px;">Etiquetas SEO</th>
        </tr>
      `;
    } else {
      thead.innerHTML = `
        <tr>
          <th style="width: 120px;">SKU</th>
          <th style="width: 180px;">Nombre</th>
          <th>Descripción</th>
          <th style="width: 180px;">Categorías</th>
          <th style="width: 180px;">Etiquetas</th>
          ${activeCatalogSubTab === 'pending' ? '<th style="width: 100px;">Imágenes</th>' : ''}
        </tr>
      `;
    }

    if (data.length === 0) {
      catalogTbody.innerHTML = `<tr><td colspan="${activeCatalogSubTab === 'pending' ? 6 : 5}" class="td-empty">No se encontraron productos en esta sección.</td></tr>`;
      catalogCounter.textContent = 'Mostrando 0 productos';
      return;
    }

    data.forEach(p => {
      const tr = document.createElement('tr');
      
      if (activeCatalogSubTab === 'processed') {
        tr.innerHTML = `
          <td><span class="sku-badge">${escapeHtml(p.sku || p.SKU || '')}</span></td>
          <td><strong>${escapeHtml(p.nombre || p.Nombre || '')}</strong></td>
          <td class="td-desc">${escapeHtml(p.descripcion || p.Descripción || '')}</td>
          <td><span style="color: #6ee7b7;">${escapeHtml(p.categorias || p.Categorías || '')}</span></td>
          <td><small style="color: #94a3b8;">${escapeHtml(p.etiquetas || p.Etiquetas || '')}</small></td>
        `;
      } else {
        tr.innerHTML = `
          <td><span class="sku-badge">${escapeHtml(p.SKU || p.sku || '')}</span></td>
          <td><strong>${escapeHtml(p.Nombre || p.nombre || '')}</strong></td>
          <td class="td-desc">${escapeHtml(p.Descripción || p.descripcion || '')}</td>
          <td><span>${escapeHtml(p.Categorías || p.categorias || '')}</span></td>
          <td><small style="color: #94a3b8;">${escapeHtml(p.Etiquetas || p.etiquetas || '')}</small></td>
          ${activeCatalogSubTab === 'pending' ? `<td>${p.Imágenes ? '📸 Sí' : '❌ No'}</td>` : ''}
        `;
      }
      catalogTbody.appendChild(tr);
    });

    catalogCounter.textContent = `Mostrando ${data.length} productos`;
  };

  // Filtrado reactivo en la tabla
  catalogSearch.addEventListener('input', () => {
    const query = catalogSearch.value.toLowerCase().trim();
    if (!query) {
      renderCatalogTable(catalogData);
      return;
    }

    const filtered = catalogData.filter(p => {
      const sku = (p.sku || p.SKU || '').toLowerCase();
      const nombre = (p.nombre || p.Nombre || '').toLowerCase();
      const desc = (p.descripcion || p.Descripción || '').toLowerCase();
      const cat = (p.categorias || p.Categorías || '').toLowerCase();
      
      return sku.includes(query) || nombre.includes(query) || desc.includes(query) || cat.includes(query);
    });

    renderCatalogTable(filtered);
  });

  catalogTabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      catalogSearch.value = '';
      loadCatalogSubTab(btn.dataset.subtab);
    });
  });

  // --- EDITOR DE TAXONOMÍA ---
  const loadTaxonomy = async () => {
    try {
      const res = await fetch('/api/taxonomy');
      if (!res.ok) throw new Error('Error al cargar taxonomía');
      const content = await res.text();
      taxonomyTextarea.value = content;
      updateTaxonomyLineNumbers();
    } catch (err) {
      showToast('Error al leer la taxonomía.', 'error');
    }
  };

  const updateTaxonomyLineNumbers = () => {
    const lines = taxonomyTextarea.value.split('\n');
    const numbers = Array.from({ length: lines.length }, (_, i) => i + 1).join('<br>');
    taxonomyLineNumbers.innerHTML = numbers;
  };

  taxonomyTextarea.addEventListener('input', updateTaxonomyLineNumbers);
  taxonomyTextarea.addEventListener('scroll', () => {
    taxonomyLineNumbers.scrollTop = taxonomyTextarea.scrollTop;
  });

  btnSaveTaxonomy.addEventListener('click', async () => {
    btnSaveTaxonomy.disabled = true;
    try {
      const res = await fetch('/api/taxonomy', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body: taxonomyTextarea.value
      });

      if (!res.ok) throw new Error('Error al guardar');
      showToast('Taxonomía guardada con éxito.', 'success');
    } catch (err) {
      showToast('No se pudo guardar la taxonomía.', 'error');
    } finally {
      btnSaveTaxonomy.disabled = false;
    }
  });

  // --- PANEL DE CONFIGURACIÓN ---
  const loadConfig = async () => {
    try {
      const res = await fetch('/api/config');
      if (!res.ok) throw new Error('Error cargando config');
      const data = await res.json();

      configApiKey.value = data.apiKeyRaw || '';
      configInputCsv.value = data.inputCsv || '';
      configOutputCsv.value = data.outputCsv || '';
      configTaxonomyFile.value = data.taxonomyFile || '';
      configTrackingFile.value = data.trackingFile || '';
      configBatchSize.value = data.batchSize || '10';
      configWaitMs.value = data.waitMs || '5000';
    } catch (err) {
      showToast('Error al leer el archivo de configuración .env.', 'error');
    }
  };

  btnToggleApiKey.addEventListener('click', () => {
    if (configApiKey.type === 'password') {
      configApiKey.type = 'text';
      btnToggleApiKey.textContent = '🙈';
    } else {
      configApiKey.type = 'password';
      btnToggleApiKey.textContent = '👁️';
    }
  });

  btnSaveConfig.addEventListener('click', async () => {
    btnSaveConfig.disabled = true;
    const data = {
      apiKey: configApiKey.value.trim(),
      inputCsv: configInputCsv.value.trim(),
      outputCsv: configOutputCsv.value.trim(),
      taxonomyFile: configTaxonomyFile.value.trim(),
      trackingFile: configTrackingFile.value.trim(),
      batchSize: parseInt(configBatchSize.value, 10),
      waitMs: parseInt(configWaitMs.value, 10)
    };

    try {
      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });

      const resData = await res.json();
      if (!res.ok) throw new Error(resData.error || 'Error al guardar');

      showToast('Configuración .env actualizada con éxito.', 'success');
      updateDashboardStats(); // Recargar estadísticas en caso de cambio de ruta
    } catch (err) {
      showToast(`Error al guardar configuración: ${err.message}`, 'error');
    } finally {
      btnSaveConfig.disabled = false;
    }
  });

  // --- EJECUCIÓN DEL PROCESAMIENTO (SSE & BOTONES) ---
  const appendConsoleLine = (message, level = 'info') => {
    const line = document.createElement('div');
    line.className = `terminal-line ${level}`;
    
    const now = new Date();
    const pad = (n) => n.toString().padStart(2, '0');
    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    line.textContent = `[${time}] ${message}`;
    terminalConsole.appendChild(line);
    
    // Auto-scroll al final
    terminalConsole.scrollTop = terminalConsole.scrollHeight;
  };

  btnClearTerminal.addEventListener('click', () => {
    terminalConsole.innerHTML = '';
    appendConsoleLine('Consola limpiada por el usuario.', 'system');
  });

  const setupSSE = () => {
    if (sseSource) {
      sseSource.close();
    }

    sseSource = new EventSource('/api/process/logs');

    sseSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        // Conexión inicial
        if (data.type === 'connected') {
          handleProcessingState(data.isProcessing);
          if (data.lastProgress && data.isProcessing) {
            updateProgressBar(data.lastProgress);
          }
        }

        // Logs de Consola
        if (data.type === 'log') {
          appendConsoleLine(data.message, data.level);
        }

        // Progreso de Lotes
        if (data.type === 'progress') {
          updateProgressBar(data.data);
        }
      } catch (err) {
        console.error('SSE Error parsing JSON:', err);
      }
    };

    sseSource.onerror = (err) => {
      console.warn('SSE canal desconectado. Intentando reconexión automática...');
      document.getElementById('connection-dot').className = 'dot pulse-orange';
      document.getElementById('connection-text').textContent = 'Reconectando...';
    };

    sseSource.onopen = () => {
      document.getElementById('connection-dot').className = 'dot pulse-green';
      document.getElementById('connection-text').textContent = 'Servidor Conectado';
    };
  };

  const handleProcessingState = (isProc) => {
    if (isProc) {
      btnStartProcess.disabled = true;
      btnStopProcess.disabled = false;
      document.getElementById('ai-status-badge').className = 'quick-status-badge warn';
      document.getElementById('ai-status-badge').querySelector('.badge-dot').style.backgroundColor = '#fbbf24';
      document.getElementById('ai-status-text').textContent = 'Procesando Lotes';
      processProgressBox.style.display = 'flex';
    } else {
      btnStartProcess.disabled = false;
      btnStopProcess.disabled = true;
      document.getElementById('ai-status-badge').className = 'quick-status-badge';
      document.getElementById('ai-status-badge').querySelector('.badge-dot').style.backgroundColor = '#10b981';
      document.getElementById('ai-status-text').textContent = 'IA Lista';
      
      // Recargar stats y subtab activo si termina
      updateDashboardStats();
      if (activeTab === 'catalog') loadCatalogSubTab(activeCatalogSubTab);
    }
  };

  const updateProgressBar = (progress) => {
    const pct = progress.percentage || 0;
    progressBarFill.style.width = `${pct}%`;
    progressPercentageText.textContent = `${pct}%`;
    
    if (pct === 100) {
      progressStatusText.innerHTML = '✨ ¡Completado!';
      progressCountsText.textContent = `Todos los lotes procesados con éxito.`;
      setTimeout(() => {
        handleProcessingState(false);
      }, 1000);
    } else {
      progressStatusText.innerHTML = `<span class="spinner" style="width: 14px; height: 14px; border-width: 2px; display: inline-block; vertical-align: middle; margin-right: 6px;"></span> Procesando Lote ${progress.current} de ${progress.total}...`;
      progressCountsText.textContent = `Enviados ${progress.processed} productos (${progress.pending} restantes)`;
    }
  };

  // Botón: Iniciar Proceso
  btnStartProcess.addEventListener('click', async () => {
    btnStartProcess.disabled = true;
    appendConsoleLine('Lanzando petición de procesamiento al backend...', 'system');
    
    try {
      const res = await fetch('/api/process/start', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error al iniciar');

      showToast('Procesamiento SEO iniciado.', 'success');
      handleProcessingState(true);
    } catch (err) {
      appendConsoleLine(`Error al iniciar procesamiento: ${err.message}`, 'error');
      showToast(`Fallo al arrancar: ${err.message}`, 'error');
      btnStartProcess.disabled = false;
    }
  });

  // Botón: Detener Proceso
  btnStopProcess.addEventListener('click', async () => {
    btnStopProcess.disabled = true;
    appendConsoleLine('Enviando solicitud de detención de emergencia...', 'system');
    
    try {
      const res = await fetch('/api/process/stop', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        showToast('Parada solicitada con éxito. Se detendrá al finalizar el lote activo.', 'warn');
      } else {
        showToast('No se pudo detener el proceso.', 'error');
      }
    } catch (err) {
      appendConsoleLine(`Error en detención: ${err.message}`, 'error');
      btnStopProcess.disabled = false;
    }
  });

  // --- HELPERS ---
  const escapeHtml = (text) => {
    if (typeof text !== 'string') return text;
    const map = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#039;'
    };
    return text.replace(/[&<>"']/g, m => map[m]);
  };

  // --- INICIALIZACIÓN DE LA APP ---
  const init = () => {
    switchTab('dashboard');
    updateDashboardStats();
    setupSSE();
  };

  init();
});
