(() => {
  const TOTAL_CHECKOUTS = 24;
  const SHIFT_DURATION_MINUTES = 9 * 60 + 30; // 9 horas e 30 minutos = 570 min
  const STORAGE_KEY = 'frente_caixa_monitor_v2';

  // Paleta de cores distintas para destacar horários de entrada diferentes
  const ENTRY_COLOR_PALETTE = [
    { bg: '#FFF3CD', border: '#E0A800', text: '#664D03' }, // Âmbar suave
    { bg: '#D1E7DD', border: '#198754', text: '#0F5132' }, // Verde menta
    { bg: '#F8D7DA', border: '#DC3545', text: '#842029' }, // Coral / rosé
    { bg: '#E2D9F3', border: '#6F42C1', text: '#432874' }, // Lilás
    { bg: '#FCE4EC', border: '#D81B60', text: '#880E4F' }, // Rosa choque suave
    { bg: '#E0F2F1', border: '#00897B', text: '#004D40' }, // Turquesa
    { bg: '#FFF0E0', border: '#E65100', text: '#BF360C' }, // Pêssego / laranja
    { bg: '#E8EAF6', border: '#3949AB', text: '#1A237E' }  // Índigo suave
  ];

  const defaultState = {
    operators: [],      // Base global de colaboradores
    dailySelections: {} // { 'YYYY-MM-DD': { [id]: true/false } }
  };

  let appData = JSON.parse(localStorage.getItem(STORAGE_KEY)) || defaultState;
  if (!Array.isArray(appData.operators)) appData.operators = [];
  if (!appData.dailySelections || typeof appData.dailySelections !== 'object') {
    appData.dailySelections = {};
  }

  let selectedDate = getTodayISO();
  let referenceTime = getCurrentTimeHM();
  let activeFilter = 'all'; // 'all' | 'morning-mid' | 'afternoon-night'

  // Elementos DOM
  const spinner = document.getElementById('app-spinner');
  const dateInput = document.getElementById('operation-date');
  const refTimeInput = document.getElementById('reference-time');
  const dayBadge = document.getElementById('day-badge');
  const refDisplay = document.getElementById('ref-display');
  const opForm = document.getElementById('operator-form');
  const opListEl = document.getElementById('operators-list');
  const selectedCountEl = document.getElementById('selected-count');
  const currentPctEl = document.getElementById('current-workforce-pct');
  const currentCountEl = document.getElementById('current-workforce-count');
  const progressFillEl = document.getElementById('workforce-progress');
  const timelineEl = document.getElementById('projection-timeline');
  const marqueeTrack = document.getElementById('marquee-track');

  // ================= UTILITÁRIOS DE DATA E HORA =================
  function getTodayISO() {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now - offset).toISOString().split('T')[0];
  }

  function getCurrentTimeHM() {
    const now = new Date();
    return now.toTimeString().slice(0, 5);
  }

  function timeToMinutes(hm) {
    const [h, m] = hm.split(':').map(Number);
    return h * 60 + m;
  }

  // Para ordenação de 12:00 até 00:00, 00:00 representa o fim do ciclo noturno (1440 min)
  function getSortMinutes(hm) {
    const mins = timeToMinutes(hm);
    return mins === 0 ? 1440 : mins;
  }

  function minutesToTime(totalMin) {
    const normalized = ((totalMin % 1440) + 1440) % 1440;
    const h = String(Math.floor(normalized / 60)).padStart(2, '0');
    const m = String(normalized % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  function formatDateBR(isoDate) {
    const [y, m, d] = isoDate.split('-');
    const dateObj = new Date(Number(y), Number(m) - 1, Number(d));
    const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    return `${weekdays[dateObj.getDay()]}, ${d}/${m}/${y}`;
  }

  function matchesFilter(entryHM, filter) {
    if (filter === 'all') return true;
    const mins = timeToMinutes(entryHM);
    if (filter === 'morning-mid') {
      // Até 11:59 (00:00 a 11:59 -> 0 a 719 min)
      return mins >= 0 && mins <= (11 * 60 + 59);
    }
    if (filter === 'afternoon-night') {
      // Das 12:00 até 00:00 (720 min a 1439 min, ou 00:00 = 0 min no fechamento noturno)
      return mins >= (12 * 60) || mins === 0;
    }
    return true;
  }

  function getColorForEntryTime(entryHM, orderedUniqueTimes) {
    const idx = orderedUniqueTimes.indexOf(entryHM);
    const safeIdx = idx >= 0 ? idx : 0;
    return ENTRY_COLOR_PALETTE[safeIdx % ENTRY_COLOR_PALETTE.length];
  }

  // ================= RELÓGIO EM TEMPO REAL & PARALLAX =================
  function updateLiveClock() {
    const now = new Date();
    document.getElementById('current-date').textContent = now.toLocaleDateString('pt-BR');
    document.getElementById('current-time').textContent = now.toLocaleTimeString('pt-BR');
  }
  setInterval(updateLiveClock, 1000);
  updateLiveClock();

  window.addEventListener('scroll', () => {
    const bg = document.querySelector('.parallax-bg');
    if (bg) {
      bg.style.transform = `translateY(${window.scrollY * 0.35}px)`;
    }
  });

  // ================= SCROLL REVEAL =================
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
      }
    });
  }, { threshold: 0.1 });

  document.querySelectorAll('.reveal').forEach(el => observer.observe(el));

  // ================= ESTADO POR DATA + BASE COMPARTILHADA =================
  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appData));
  }

  function ensureDateSelectionMap(dateKey) {
    if (!appData.dailySelections[dateKey]) {
      const map = {};
      appData.operators.forEach(op => {
        map[op.id] = Boolean(op.defaultSelected);
      });
      appData.dailySelections[dateKey] = map;
    }
    return appData.dailySelections[dateKey];
  }

  function isOperatorSelectedOnDate(op, dateKey) {
    const dayMap = ensureDateSelectionMap(dateKey);
    if (typeof dayMap[op.id] === 'boolean') {
      return dayMap[op.id];
    }
    dayMap[op.id] = Boolean(op.defaultSelected);
    return dayMap[op.id];
  }

  function setOperatorSelectedOnDate(opId, dateKey, isSelected) {
    const dayMap = ensureDateSelectionMap(dateKey);
    dayMap[opId] = isSelected;
    saveState();
  }

  function getSortedOperatorsForDate(dateKey) {
    return appData.operators
      .map(op => ({
        ...op,
        selected: isOperatorSelectedOnDate(op, dateKey)
      }))
      .sort((a, b) => {
        const diff = getSortMinutes(a.entry) - getSortMinutes(b.entry);
        return diff !== 0 ? diff : a.name.localeCompare(b.name, 'pt-BR');
      });
  }

  // ================= CÁLCULO DE FORÇA DE TRABALHO & PROJEÇÃO =================
  function calculateProjections() {
    const allOps = getSortedOperatorsForDate(selectedDate);
    const activeOps = allOps.filter(op => op.selected);
    selectedCountEl.textContent = activeOps.length;

    const refMin = timeToMinutes(referenceTime);
    refDisplay.textContent = `Ref: ${referenceTime}`;

    const intervals = activeOps.map(op => {
      const startMin = timeToMinutes(op.entry);
      const endMin = startMin + SHIFT_DURATION_MINUTES;
      return {
        ...op,
        startMin,
        endMin,
        exitFormatted: minutesToTime(endMin)
      };
    });

    const currentlyWorking = intervals.filter(op => refMin >= op.startMin && refMin < op.endMin);
    const currentCount = currentlyWorking.length;
    const currentPct = ((currentCount / TOTAL_CHECKOUTS) * 100).toFixed(1);

    currentPctEl.textContent = `${currentPct}%`;
    currentCountEl.textContent = `${currentCount} de ${TOTAL_CHECKOUTS} checkouts cobertos no horário de referência`;
    progressFillEl.style.width = `${Math.min(100, currentPct)}%`;

    const futureExits = [...new Set(
      currentlyWorking.map(op => op.endMin)
    )].sort((a, b) => a - b);

    timelineEl.innerHTML = '';

    if (activeOps.length === 0) {
      timelineEl.innerHTML = `<div class="timeline-card">Nenhum operador selecionado para ${formatDateBR(selectedDate)}. Clique nos nomes da lista para ativar.</div>`;
      updateMarquee(currentCount, currentPct, []);
      return { currentCount, currentPct, steps: [], intervals };
    }

    if (currentlyWorking.length === 0) {
      const nextEntries = intervals.filter(op => op.startMin > refMin).sort((a, b) => a.startMin - b.startMin);
      if (nextEntries.length > 0) {
        const firstEntry = nextEntries[0].startMin;
        timelineEl.innerHTML = `<div class="timeline-card">Nenhum operador ativo às ${referenceTime}. Próxima entrada prevista às <strong>${minutesToTime(firstEntry)}</strong>.</div>`;
      } else {
        timelineEl.innerHTML = `<div class="timeline-card critical">Todos os operadores selecionados já encerraram a jornada de 09h30 antes das ${referenceTime}.</div>`;
      }
      updateMarquee(0, '0.0', []);
      return { currentCount: 0, currentPct: '0.0', steps: [], intervals };
    }

    const steps = [];
    let checkpointStart = refMin;

    futureExits.forEach((exitTimeMin, index) => {
      const workingInWindow = intervals.filter(
        op => op.startMin <= checkpointStart && op.endMin >= exitTimeMin
      );
      const count = workingInWindow.length;
      const pct = ((count / TOTAL_CHECKOUTS) * 100).toFixed(1);
      const exitStr = minutesToTime(exitTimeMin);

      const stepObj = {
        index: index + 1,
        count,
        pct,
        until: exitStr
      };
      steps.push(stepObj);

      const card = document.createElement('div');
      card.className = `timeline-card ${Number(pct) < 50 ? 'critical' : ''}`;
      card.innerHTML = `
        <div>
          <strong>Força de trabalho ${stepObj.index}:</strong> ${count} COLABORADOR(ES) — <strong>${pct}%</strong> até <strong>${exitStr}</strong>
        </div>
        <span>${Number(pct) < 50 ? '⚠️ Atenção' : '✅ OK'}</span>
      `;
      timelineEl.appendChild(card);

      checkpointStart = exitTimeMin;
    });

    const lastExitStr = minutesToTime(futureExits[futureExits.length - 1]);
    const zeroCard = document.createElement('div');
    zeroCard.className = 'timeline-card critical';
    zeroCard.innerHTML = `
      <div>
        <strong>Após ${lastExitStr}:</strong> 0 COLABORADORES — <strong>0.0%</strong> (Fim das jornadas ativas)
      </div>
      <span>🛑 Encerrado</span>
    `;
    timelineEl.appendChild(zeroCard);

    updateMarquee(currentCount, currentPct, steps);
    return { currentCount, currentPct, steps, intervals };
  }

  function updateMarquee(currentCount, currentPct, steps) {
    const dateLabel = formatDateBR(selectedDate);
    if (steps.length === 0) {
      marqueeTrack.innerHTML = `<span>📅 ${dateLabel} | Ref ${referenceTime}: Força de trabalho ativa em ${currentPct}% (${currentCount}/24 checkouts).</span>`;
      return;
    }
    const alertsText = steps
      .map(s => `Faixa ${s.index}: ${s.count} op. (${s.pct}%) até ${s.until}`)
      .join('  •  ');
    marqueeTrack.innerHTML = `<span>📅 ${dateLabel} | Atual (${referenceTime}): ${currentPct}% (${currentCount}/24)  ⚡  PROJEÇÃO: ${alertsText}</span>`;
  }

  // ================= RENDERIZAÇÃO, FILTRO, ORDENAÇÃO & CORES =================
  function renderOperators() {
    const sortedAll = getSortedOperatorsForDate(selectedDate);
    dayBadge.textContent = formatDateBR(selectedDate);
    opListEl.innerHTML = '';

    // Lista ordenada de horários de entrada distintos para atribuir cor única a cada horário
    const uniqueEntryTimes = [...new Set(sortedAll.map(op => op.entry))].sort(
      (a, b) => getSortMinutes(a) - getSortMinutes(b)
    );

    const filteredList = sortedAll.filter(op => matchesFilter(op.entry, activeFilter));

    if (sortedAll.length === 0) {
      opListEl.innerHTML = `<p class="hint">Nenhum colaborador cadastrado ainda. Use o formulário acima para adicionar.</p>`;
      calculateProjections();
      return;
    }

    if (filteredList.length === 0) {
      opListEl.innerHTML = `<p class="hint">Nenhum colaborador encontrado neste filtro de horário para ${formatDateBR(selectedDate)}.</p>`;
      calculateProjections();
      return;
    }

    filteredList.forEach((op) => {
      const exitStr = minutesToTime(timeToMinutes(op.entry) + SHIFT_DURATION_MINUTES);
      const colorStyle = getColorForEntryTime(op.entry, uniqueEntryTimes);

      const item = document.createElement('div');
      item.className = `operator-item ${op.selected ? 'selected' : ''}`;
      item.style.borderLeftWidth = '6px';
      item.style.borderLeftColor = colorStyle.border;

      item.innerHTML = `
        <div class="op-info">
          <span class="op-name">${op.selected ? '🔵' : '⚪'} ${op.name}</span>
          <span class="op-details">
            <span class="entry-time-tag" style="background:${colorStyle.bg}; color:${colorStyle.text}; border-color:${colorStyle.border};">
              Entrada ${op.entry}
            </span>
            Turno: <strong>${op.shift}</strong> • Saída (+09h30): <strong>${exitStr}</strong>
          </span>
        </div>
        <div class="op-actions">
          <button class="btn btn-outline btn-sm edit-op-btn" data-id="${op.id}" title="Editar operador">✏️</button>
          <button class="delete-op-btn" data-id="${op.id}" title="Remover operador">✕</button>
        </div>
      `;

      // Alterna seleção apenas na data escolhida
      item.addEventListener('click', (e) => {
        if (e.target.closest('.edit-op-btn') || e.target.closest('.delete-op-btn')) return;
        const nextState = !op.selected;
        setOperatorSelectedOnDate(op.id, selectedDate, nextState);
        renderOperators();
      });

      // Edita dados do colaborador (nome, turno ou entrada)
      item.querySelector('.edit-op-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        const target = appData.operators.find(itemOp => itemOp.id === op.id);
        if (!target) return;

        const newName = prompt('Nome do colaborador:', target.name);
        if (newName === null) return;
        const trimmedName = newName.trim();
        if (!trimmedName) return;

        const newShift = prompt('Turno (Manhã, Intermediário, Tarde/Noite):', target.shift);
        if (newShift === null) return;

        const newEntry = prompt('Horário de entrada (HH:MM):', target.entry);
        if (newEntry === null || !/^\d{2}:\d{2}$/.test(newEntry.trim())) {
          alert('Informe um horário válido no formato HH:MM (ex: 07:00).');
          return;
        }

        target.name = trimmedName;
        target.shift = newShift.trim() || target.shift;
        target.entry = newEntry.trim();
        saveState();
        renderOperators();
      });

      // Exclui colaborador da base
      item.querySelector('.delete-op-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        appData.operators = appData.operators.filter(itemOp => itemOp.id !== op.id);
        Object.keys(appData.dailySelections).forEach(dKey => {
          delete appData.dailySelections[dKey][op.id];
        });
        saveState();
        renderOperators();
      });

      opListEl.appendChild(item);
    });

    calculateProjections();
  }

  // Botões de filtro por faixa de horário
  document.querySelectorAll('.filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter;
      document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderOperators();
    });
  });

  // ================= EVENTOS DE FORMULÁRIO E CONTROLES =================
  dateInput.value = selectedDate;
  refTimeInput.value = referenceTime;

  dateInput.addEventListener('change', (e) => {
    selectedDate = e.target.value || getTodayISO();
    renderOperators();
  });

  refTimeInput.addEventListener('change', (e) => {
    referenceTime = e.target.value || getCurrentTimeHM();
    calculateProjections();
  });

  document.getElementById('btn-now-ref').addEventListener('click', () => {
    referenceTime = getCurrentTimeHM();
    refTimeInput.value = referenceTime;
    calculateProjections();
  });

  opForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('op-name').value.trim();
    const shift = document.getElementById('op-shift').value;
    const entry = document.getElementById('op-entry').value;

    if (!name || !entry) return;

    const newOp = {
      id: Date.now(),
      name,
      shift,
      entry,
      defaultSelected: true
    };

    appData.operators.push(newOp);
    setOperatorSelectedOnDate(newOp.id, selectedDate, true);
    saveState();

    opForm.reset();
    renderOperators();
  });

  document.getElementById('btn-select-all').addEventListener('click', () => {
    const list = getSortedOperatorsForDate(selectedDate);
    const anyUnselected = list.some(op => !op.selected);
    const dayMap = ensureDateSelectionMap(selectedDate);
    appData.operators.forEach(op => {
      dayMap[op.id] = anyUnselected;
    });
    saveState();
    renderOperators();
  });

  // ================= MENUS (HAMBÚRGUER & KEBAB) =================
  const sideMenu = document.getElementById('side-menu');
  const backdrop = document.getElementById('menu-backdrop');
  const kebabDropdown = document.getElementById('kebab-dropdown');

  function toggleSideMenu(open) {
    sideMenu.classList.toggle('open', open);
    backdrop.classList.toggle('active', open);
  }

  document.getElementById('hamburger-btn').addEventListener('click', () => toggleSideMenu(true));
  document.getElementById('close-menu-btn').addEventListener('click', () => toggleSideMenu(false));
  backdrop.addEventListener('click', () => {
    toggleSideMenu(false);
    kebabDropdown.classList.remove('open');
  });

  document.getElementById('kebab-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    kebabDropdown.classList.toggle('open');
  });

  document.addEventListener('click', () => kebabDropdown.classList.remove('open'));

  document.getElementById('nav-iniciar').addEventListener('click', () => {
    toggleSideMenu(false);
    selectedDate = getTodayISO();
    referenceTime = getCurrentTimeHM();
    dateInput.value = selectedDate;
    refTimeInput.value = referenceTime;
    renderOperators();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  const modalSobre = document.getElementById('modal-sobre');
  document.getElementById('nav-sobre').addEventListener('click', () => {
    toggleSideMenu(false);
    modalSobre.classList.add('open');
  });
  document.getElementById('close-sobre-btn').addEventListener('click', () => modalSobre.classList.remove('open'));

  const modalSair = document.getElementById('modal-sair');
  document.getElementById('nav-sair').addEventListener('click', () => {
    toggleSideMenu(false);
    modalSair.classList.add('open');
  });
  document.getElementById('cancel-sair-btn').addEventListener('click', () => modalSair.classList.remove('open'));
  document.getElementById('confirm-sair-btn').addEventListener('click', () => {
    modalSair.classList.remove('open');
    document.body.innerHTML = `
      <div style="height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1C463C;color:#EDEBE6;text-align:center;padding:20px;">
        <h2 style="color:#F0A818;margin-bottom:10px;">Sessão Encerrada</h2>
        <p style="margin-bottom:20px;">Seus registros permanecem salvos localmente neste dispositivo.</p>
        <button onclick="location.reload()" style="padding:10px 20px;background:#F0A818;color:#1C463C;border:none;border-radius:8px;font-weight:bold;cursor:pointer;">Reabrir Aplicação</button>
      </div>
    `;
  });

  // ================= GERAÇÃO DE PDF EM FOLHA ÚNICA & COMPARTILHAMENTO =================
  function populatePdfSheet() {
    const { currentCount, currentPct, steps, intervals } = calculateProjections();
    const now = new Date();
    const refMin = timeToMinutes(referenceTime);

    document.getElementById('pdf-op-date').textContent = `Data da Escala: ${formatDateBR(selectedDate)}`;
    document.getElementById('pdf-ref-time').textContent = `Horário de Referência:${referenceTime}`;

    const projContainer = document.getElementById('pdf-projections');
    let projHtml = `<div class="pdf-proj-item"><strong>Força de Trabalho Atual (${referenceTime}):</strong> ${currentCount} de 24 checkouts (${currentPct}%)</div>`;
    steps.forEach(s => {
      projHtml += `<div class="pdf-proj-item"><strong>Força de trabalho ${s.index}:</strong> ${s.count} colaboradores (${s.pct}%) até <strong>${s.until}</strong></div>`;
    });
    projContainer.innerHTML = projHtml;

    const tbody = document.getElementById('pdf-operators-tbody');
    tbody.innerHTML = '';
    intervals.forEach(op => {
      const isWorking = refMin >= op.startMin && refMin < op.endMin;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td><strong>${op.name}</strong></td>
        <td>${op.shift}</td>
        <td>${op.entry}</td>
        <td>${op.exitFormatted}</td>
        <td>${isWorking ? 'Ativo no Checkout' : (refMin < op.startMin ? 'Aguardando Entrada' : 'Jornada Encerrada')}</td>
      `;
      tbody.appendChild(tr);
    });

    document.getElementById('pdf-footer-timestamp').textContent =
      `Relatório gerado em: ${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR')}`;
  }

  function getPdfOptions() {
    return {
      margin: 0,
      filename: `Forca_Trabalho_${selectedDate}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true },
      jsPDF: { unit: 'px', format: [794, 1122], orientation: 'portrait' }
    };
  }

  document.getElementById('btn-export-pdf').addEventListener('click', () => {
    kebabDropdown.classList.remove('open');
    populatePdfSheet();
    const element = document.getElementById('pdf-sheet');
    html2pdf().set(getPdfOptions()).from(element).save();
  });

  document.getElementById('btn-share-report').addEventListener('click', async () => {
    kebabDropdown.classList.remove('open');
    populatePdfSheet();
    const element = document.getElementById('pdf-sheet');

    try {
      const pdfBlob = await html2pdf().set(getPdfOptions()).from(element).outputPdf('blob');
      const file = new File([pdfBlob], `Forca_Trabalho_${selectedDate}.pdf`, { type: 'application/pdf' });

      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: `Força de Trabalho - ${formatDateBR(selectedDate)}`,
          text: `Relatório de cobertura dos 24 checkouts para ${formatDateBR(selectedDate)}.`,
          files: [file]
        });
      } else {
        html2pdf().set(getPdfOptions()).from(element).save();
        alert('O PDF foi salvo no dispositivo. Utilize o menu de compartilhamento do celular para enviá-lo por WhatsApp ou E-mail.');
      }
    } catch (err) {
      console.error('Erro ao compartilhar:', err);
    }
  });

  // ================= INICIALIZAÇÃO =================
  window.addEventListener('load', () => {
    renderOperators();
    setTimeout(() => {
      spinner.classList.add('hidden');
    }, 450);
  });
})();