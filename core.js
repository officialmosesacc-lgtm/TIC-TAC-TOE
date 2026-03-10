/* Core.js - Fixed version (DOMContentLoaded + defensive checks)
   - Preserves all features: AI (easy/medium/hard/god), sounds, win-line, history, scoreboard
   - Only change file needed to fix "Add AI not working" and "can't place X/O" issues
*/

(function () {
  // Keep a top-level wrapper to avoid leaking globals
  'use strict';

  // Utility: safe JSON parse
  function safeJSONParse(s, fallback) {
    try { return JSON.parse(s); } catch (e) { return fallback; }
  }

  // Wait for DOM to be ready so all elements exist
  document.addEventListener('DOMContentLoaded', () => {
    // ---------- DOM references (queried after DOM ready) ----------
    const boardEl = document.getElementById('board');
    const statusEl = document.getElementById('status');
    const restartBtn = document.getElementById('restartBtn');
    const resetScoreBtn = document.getElementById('resetScoreBtn');
    const scoreXEl = document.getElementById('scoreX');
    const scoreOEl = document.getElementById('scoreO');
    const scoreDEl = document.getElementById('scoreD');

    // AI UI
    const toggleAiBtn = document.getElementById('toggleAiBtn');
    const aiPanel = document.getElementById('aiPanel');
    const aiBadge = document.getElementById('aiBadge');

    // History UI
    const historyListEl = document.getElementById('historyList');
    const historyEmptyEl = document.getElementById('historyEmpty');
    const clearHistoryBtn = document.getElementById('clearHistoryBtn');

    // cells
    let cells = Array.from(document.querySelectorAll('.cell')); // may be re-used

    // ---------- Game state ----------
    let board = Array(9).fill(null); // null | 'X' | 'O'
    let currentPlayer = 'X';
    let isGameActive = true;
    let currentMode = 'pvp'; // 'pvp' or 'pvc'

    const WIN_COMBOS = [
      [0,1,2],[3,4,5],[6,7,8],
      [0,3,6],[1,4,7],[2,5,8],
      [0,4,8],[2,4,6]
    ];

    // ---------- Persistence keys ----------
    const STORAGE_KEY = 'tttScore';
    const HISTORY_KEY = 'tttHistory';
    const MAX_HISTORY = 50;

    // ---------- Scoreboard ----------
    let score = { X: 0, O: 0, D: 0 };

    // ---------- AI state ----------
    let aiEnabled = false;
    let aiSide = 'O';
    let aiDifficulty = 'easy';
    let humanSide = 'X';

    // ---------- Audio ----------
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const audioCtx = AudioCtx ? new AudioCtx() : null;
    function playBeep({freq=440, type='sine', dur=0.06, vol=0.06, decay=0.12} = {}) {
      if(!audioCtx) return;
      const now = audioCtx.currentTime;
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(vol, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + decay + dur);
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start(now);
      o.stop(now + dur + decay);
    }
    function playClick() { playBeep({freq: 880, type:'square', dur:0.04, vol:0.035, decay:0.08}); }
    function playBubble() { playBeep({freq: 440, type:'sine', dur:0.16, vol:0.04, decay:0.24}); }
    function playWinTone() {
      if(!audioCtx) return;
      playBeep({freq: 660, type:'sine', dur:0.2, vol:0.06, decay:0.2});
      setTimeout(()=> playBeep({freq: 880, type:'sine', dur:0.18, vol:0.06, decay:0.18}), 160);
    }
    function playDrawTone() { playBeep({freq: 360, type:'sine', dur:0.18, vol:0.04, decay:0.18}); }

    // ---------- Persistence helpers ----------
    function loadScore(){
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if(raw) {
          const parsed = safeJSONParse(raw, null);
          if(parsed && typeof parsed === 'object') score = parsed;
        }
      } catch(e){ console.warn('loadScore error', e); }
      updateScoreUI();
    }
    function saveScore(){
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(score)); } catch(e){}
    }
    function updateScoreUI(){
      if(scoreXEl) scoreXEl.textContent = score.X ?? 0;
      if(scoreOEl) scoreOEl.textContent = score.O ?? 0;
      if(scoreDEl) scoreDEl.textContent = score.D ?? 0;
    }

    // ---------- History helpers ----------
    function loadHistory(){
      try {
        const raw = localStorage.getItem(HISTORY_KEY);
        if(!raw) return [];
        const parsed = safeJSONParse(raw, []);
        return Array.isArray(parsed) ? parsed : [];
      } catch(e){ console.warn('loadHistory', e); return []; }
    }
    function saveHistory(arr){
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(arr.slice(0, MAX_HISTORY))); } catch(e){}
    }
    function formatTimestamp(iso){
      try { return new Date(iso).toLocaleString(); } catch(e){ return iso; }
    }

    function renderHistory(){
      if(!historyListEl || !historyEmptyEl) return;
      const history = loadHistory();
      historyListEl.innerHTML = '';
      if(history.length === 0){
        historyEmptyEl.style.display = 'block';
        return;
      }
      historyEmptyEl.style.display = 'none';
      for(const item of history){
        const li = document.createElement('li');
        li.className = 'history-item';
        const left = document.createElement('div'); left.className = 'left';
        const resultLine = document.createElement('div'); resultLine.className = 'result';
        resultLine.textContent = item.winner === 'Draw' ? 'Draw' : `${item.winner} wins`;
        const meta = document.createElement('div'); meta.className = 'meta';
        const parts = [];
        parts.push(formatTimestamp(item.ts));
        if(item.mode === 'pvc'){
          parts.push(`vs Computer (${item.aiDifficulty || 'easy'})`);
          parts.push(`Player: ${item.humanSide || 'X'}`);
          parts.push(`AI: ${item.aiSide || 'O'}`);
        } else {
          parts.push('Player vs Player');
          parts.push(`You chose: ${item.humanSide || 'X'}`);
        }
        meta.textContent = parts.join(' • ');
        left.appendChild(resultLine); left.appendChild(meta);

        const right = document.createElement('div'); right.className = 'right';
        const badge = document.createElement('span'); badge.className = 'badge';
        const moves = item.boardSnapshot ? item.boardSnapshot.filter(x => x !== null).length : 0;
        badge.textContent = `${moves} moves`;
        right.appendChild(badge);

        li.appendChild(left); li.appendChild(right);
        historyListEl.appendChild(li);
      }
    }

    function addHistoryEntry({ entryWinner, entryMode, entryHumanSide, entryAiSide, entryAiDifficulty, entryBoard } = {}) {
      try {
        const hist = loadHistory();
        const entry = {
          ts: (new Date()).toISOString(),
          winner: entryWinner ?? 'Draw',
          mode: entryMode ?? currentMode ?? 'pvp',
          humanSide: entryHumanSide ?? humanSide ?? 'X',
          aiSide: (typeof entryAiSide !== 'undefined') ? entryAiSide : (aiEnabled ? aiSide : null),
          aiDifficulty: (typeof entryAiDifficulty !== 'undefined') ? entryAiDifficulty : (aiEnabled ? aiDifficulty : null),
          boardSnapshot: entryBoard ? entryBoard.slice() : board.slice()
        };
        hist.unshift(entry);
        if(hist.length > MAX_HISTORY) hist.length = MAX_HISTORY;
        saveHistory(hist);
        renderHistory();
      } catch (e) {
        console.warn('addHistoryEntry error', e);
      }
    }

    function clearHistory(){
      if(!confirm('Clear game history? This cannot be undone.')) return;
      try { localStorage.removeItem(HISTORY_KEY); } catch(e){}
      renderHistory();
    }

    // ---------- Render / preview ----------
    function updatePreviewAttributes(){
      // refresh cells list in case DOM changed
      cells = Array.from(document.querySelectorAll('.cell'));
      cells.forEach(c => {
        try { c.dataset.turnPreview = board[c.dataset.index] || currentPlayer; } catch(e){}
      });
      if(boardEl) boardEl.setAttribute('data-turn', currentPlayer);
    }

    function renderBoard(){
      // ensure cells fresh
      cells = Array.from(document.querySelectorAll('.cell'));
      cells.forEach((cell, idx) => {
        try {
          const val = board[idx];
          const prev = cell.textContent || '';
          cell.textContent = val || '';
          cell.classList.remove('x','o','win','pop');
          if(val === 'X') cell.classList.add('x');
          if(val === 'O') cell.classList.add('o');
          cell.setAttribute('aria-label', `cell ${idx+1} ${val ? 'occupied by '+val : 'empty'}`);
          if(!prev && val){
            requestAnimationFrame(()=> {
              cell.classList.add('pop');
              setTimeout(()=> cell.classList.remove('pop'), 350);
            });
          }
        } catch(e) { /* ignore cell errors */ }
      });
      updatePreviewAttributes();
    }

    // ---------- Win detection ----------
    function checkForResult(){
      for(const combo of WIN_COMBOS){
        const [a,b,c] = combo;
        if(board[a] && board[a] === board[b] && board[a] === board[c]) return { winner: board[a], combo };
      }
      if(board.every(cell => cell !== null)) return { draw: true };
      return null;
    }

    // ---------- Win-line handling ----------
    let lastWinningCombo = null;
    function clearWinningLine(){
      lastWinningCombo = null;
      if(!boardEl) return;
      const existing = boardEl.querySelector('.win-line');
      if(existing) existing.remove();
    }
    function showWinningLine(combo){
      if(!boardEl || !combo || combo.length !== 3) return;
      lastWinningCombo = combo.slice();
      clearWinningLine();
      const boardRect = boardEl.getBoundingClientRect();
      const centers = combo.map(i => {
        const el = cells[i];
        const r = el.getBoundingClientRect();
        return { x: (r.left + r.right)/2 - boardRect.left, y: (r.top + r.bottom)/2 - boardRect.top };
      });
      const p1 = centers[0], p3 = centers[2];
      const dx = p3.x - p1.x, dy = p3.y - p1.y;
      const length = Math.sqrt(dx*dx + dy*dy);
      const mx = (p1.x + p3.x)/2, my = (p1.y + p3.y)/2;
      const angle = Math.atan2(dy, dx) * (180/Math.PI);
      const line = document.createElement('div');
      line.className = 'win-line';
      line.style.width = '0px';
      line.style.left = `${mx}px`;
      line.style.top = `${my}px`;
      line.style.transform = `translate(-50%,-50%) rotate(${angle}deg)`;
      line.style.opacity = '0';
      boardEl.appendChild(line);
      requestAnimationFrame(() => {
        const extra = Math.max(20, Math.min(40, Math.round(Math.min(boardRect.width, boardRect.height) * 0.04)));
        line.style.width = `${length + extra}px`;
        line.style.opacity = '1';
        line.style.transform = `translate(-50%,-50%) rotate(${angle}deg)`;
      });
    }
    function recomputeWinLine(){
      if(!lastWinningCombo) return;
      showWinningLine(lastWinningCombo);
    }

    // ---------- Result handlers ----------
    function handleWin(winner, combo){
      isGameActive = false;
      combo.forEach(i => { try { cells[i].classList.add('win'); } catch(e){} });
      if(boardEl) boardEl.classList.add('gameover');
      if(statusEl) statusEl.textContent = `Player ${winner} wins!`;
      score[winner] = (score[winner] ?? 0) + 1;
      updateScoreUI();
      saveScore();
      if(restartBtn) restartBtn.textContent = 'Play again';
      showWinningLine(combo);
      playWinTone();

      // add history entry
      addHistoryEntry({
        entryWinner: winner,
        entryMode: currentMode,
        entryHumanSide: humanSide,
        entryAiSide: aiEnabled ? aiSide : null,
        entryAiDifficulty: aiEnabled ? aiDifficulty : null,
        entryBoard: board.slice()
      });
    }

    function handleDraw(){
      isGameActive = false;
      if(statusEl) statusEl.textContent = `It's a draw.`;
      score.D = (score.D ?? 0) + 1;
      updateScoreUI();
      saveScore();
      if(restartBtn) restartBtn.textContent = 'Play again';
      clearWinningLine();
      playDrawTone();

      addHistoryEntry({
        entryWinner: 'Draw',
        entryMode: currentMode,
        entryHumanSide: humanSide,
        entryAiSide: aiEnabled ? aiSide : null,
        entryAiDifficulty: aiEnabled ? aiDifficulty : null,
        entryBoard: board.slice()
      });
    }

    function switchPlayer(){
      currentPlayer = currentPlayer === 'X' ? 'O' : 'X';
      if(statusEl) statusEl.textContent = `Player ${currentPlayer}'s turn`;
      updatePreviewAttributes();
      if(aiEnabled && isGameActive && currentPlayer === aiSide){
        setTimeout(()=> playBubble(), 120);
        const delays = { easy: 280, medium: 420, hard: 520, god: 560 };
        const jitter = Math.floor(Math.random() * 250);
        setTimeout(()=> {
          if(isGameActive && currentPlayer === aiSide) makeAiMove();
        }, (delays[aiDifficulty] || 400) + jitter);
      }
    }

    // ---------- Moves ----------
    function applyMove(index){
      if(!isGameActive) return false;
      if(board[index] !== null) return false;
      board[index] = currentPlayer;
      playClick();
      renderBoard();
      const result = checkForResult();
      if(result){
        if(result.winner) handleWin(result.winner, result.combo);
        else if(result.draw) handleDraw();
        return true;
      }
      switchPlayer();
      return true;
    }

    // ---------- Human handlers ----------
    function onCellClick(e){
      if(!isGameActive) return;
      if(aiEnabled && currentPlayer === aiSide) return;
      const idx = Number(e.currentTarget.dataset.index);
      if(board[idx] !== null) return;
      applyMove(idx);
    }
    function onCellKeyDown(e){
      if(e.key === 'Enter' || e.key === ' '){
        e.preventDefault();
        e.currentTarget.click();
      }
      const idx = Number(e.currentTarget.dataset.index);
      if(['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'].includes(e.key)){
        e.preventDefault();
        let row = Math.floor(idx/3), col = idx % 3;
        if(e.key === 'ArrowLeft') col = (col + 2) % 3;
        if(e.key === 'ArrowRight') col = (col + 1) % 3;
        if(e.key === 'ArrowUp') row = (row + 2) % 3;
        if(e.key === 'ArrowDown') row = (row + 1) % 3;
        const newIdx = row * 3 + col;
        const cellsNow = Array.from(document.querySelectorAll('.cell'));
        if(cellsNow[newIdx]) cellsNow[newIdx].focus();
      }
    }

    // ---------- Round & scores ----------
    function restartRound(){
      board = Array(9).fill(null);
      isGameActive = true;
      if(boardEl) boardEl.classList.remove('gameover');
      if(restartBtn) restartBtn.textContent = 'Restart round';
      if(statusEl) statusEl.textContent = `Player ${currentPlayer}'s turn`;
      renderBoard();
      clearWinningLine();
      if(aiEnabled && currentPlayer === aiSide){
        const delays = { easy: 220, medium: 340, hard: 480, god: 520 };
        setTimeout(()=> {
          if(isGameActive && currentPlayer === aiSide) makeAiMove();
        }, delays[aiDifficulty] || 300);
      }
    }
    function resetScores(){
      if(!confirm('Reset scores to zero?')) return;
      score = { X:0, O:0, D:0 };
      saveScore();
      updateScoreUI();
      restartRound();
    }

    // ---------- Attach listeners (defensive) ----------
    function attachListeners(){
      // cells
      cells = Array.from(document.querySelectorAll('.cell'));
      cells.forEach(cell => {
        if(!cell) return;
        cell.removeEventListener('click', onCellClick);
        cell.removeEventListener('keydown', onCellKeyDown);
        cell.addEventListener('click', onCellClick);
        cell.addEventListener('keydown', onCellKeyDown);
      });
      // buttons
      if(restartBtn) { restartBtn.removeEventListener('click', restartRound); restartBtn.addEventListener('click', restartRound); }
      if(resetScoreBtn) { resetScoreBtn.removeEventListener('click', resetScores); resetScoreBtn.addEventListener('click', resetScores); }
      if(clearHistoryBtn) { clearHistoryBtn.removeEventListener('click', clearHistory); clearHistoryBtn.addEventListener('click', clearHistory); }

      // AI toggle (defensive)
      if(toggleAiBtn){
        toggleAiBtn.removeEventListener('click', onToggleAi);
        toggleAiBtn.addEventListener('click', onToggleAi);
      }

      if(aiPanel){
        aiPanel.removeEventListener('change', onAiPanelChange);
        aiPanel.addEventListener('change', onAiPanelChange);
      }

      // recompute win line on resize (debounced)
      window.addEventListener('resize', () => {
        if (window.__ttt_resize_timeout) clearTimeout(window.__ttt_resize_timeout);
        window.__ttt_resize_timeout = setTimeout(() => { recomputeWinLine(); }, 120);
      });
    }

    // ---------- AI controls handlers ----------
    function onToggleAi(){
      aiEnabled = !aiEnabled;
      if(aiPanel) aiPanel.classList.toggle('hidden', !aiEnabled);
      if(aiBadge) aiBadge.textContent = `AI: ${aiEnabled ? 'on' : 'off'}`;
      if(toggleAiBtn) toggleAiBtn.textContent = aiEnabled ? 'Remove AI' : 'Add AI';
      if(aiEnabled){
        const diff = document.querySelector('input[name="aiDiff"]:checked');
        const side = document.querySelector('input[name="aiSide"]:checked');
        aiDifficulty = diff ? diff.value : 'easy';
        aiSide = side ? side.value : 'O';
        if(aiBadge) aiBadge.textContent = `AI: on • ${aiDifficulty} • ${aiSide}`;
        if(isGameActive && currentPlayer === aiSide) {
          setTimeout(()=> makeAiMove(), 350);
        }
      } else {
        if(aiBadge) aiBadge.textContent = `AI: off`;
      }
    }
    function onAiPanelChange(){
      const diff = document.querySelector('input[name="aiDiff"]:checked');
      const side = document.querySelector('input[name="aiSide"]:checked');
      aiDifficulty = diff ? diff.value : 'easy';
      aiSide = side ? side.value : 'O';
      if(aiBadge) aiBadge.textContent = `AI: ${aiEnabled ? 'on' : 'off'} • ${aiDifficulty} • ${aiSide}`;
    }

    // ---------- AI algorithms (same as before) ----------
    function emptyIndices(b){
      const res = [];
      b.forEach((v,i) => { if(v === null) res.push(i); });
      return res;
    }
    function aiEasyMove(b){ const empties = emptyIndices(b); if(empties.length===0) return null; return empties[Math.floor(Math.random()*empties.length)]; }
    function aiMediumMove(b, aiSym){
      const opp = aiSym === 'X' ? 'O' : 'X';
      function findImmediateWin(sym){
        for(const i of emptyIndices(b)){
          b[i] = sym;
          const isWin = WIN_COMBOS.some(c => c.every(idx => b[idx] === sym));
          b[i] = null;
          if(isWin) return i;
        }
        return null;
      }
      const winMove = findImmediateWin(aiSym); if(winMove !== null) return winMove;
      const block = findImmediateWin(opp); if(block !== null) return block;
      if(b[4] === null) return 4;
      const corners = [0,2,6,8].filter(i => b[i] === null);
      if(corners.length) return corners[Math.floor(Math.random()*corners.length)];
      return aiEasyMove(b);
    }
    function minimax(newBoard, player, aiSym, depth=0){
      const avail = emptyIndices(newBoard);
      for(const combo of WIN_COMBOS){
        const [a,b,c] = combo;
        if(newBoard[a] && newBoard[a] === newBoard[b] && newBoard[a] === newBoard[c]){
          const winner = newBoard[a];
          if(winner === aiSym) return { score: 10 - depth };
          else return { score: depth - 10 };
        }
      }
      if(avail.length === 0) return { score: 0 };
      const moves = [];
      for(const i of avail){
        newBoard[i] = player;
        const result = minimax(newBoard, (player === 'X' ? 'O' : 'X'), aiSym, depth + 1);
        moves.push({ index: i, score: result.score });
        newBoard[i] = null;
      }
      if(player === aiSym){
        let best = moves[0];
        for(const m of moves) if(m.score > best.score) best = m;
        return best;
      } else {
        let best = moves[0];
        for(const m of moves) if(m.score < best.score) best = m;
        return best;
      }
    }
    function aiHardMove(b, aiSym){
      const mistakeChance = 0.10;
      if(Math.random() < mistakeChance) return aiMediumMove(b, aiSym);
      const copy = b.slice();
      const best = minimax(copy, aiSym, aiSym, 0);
      return best.index;
    }
    function aiGodMove(b, aiSym){
      const copy = b.slice();
      const best = minimax(copy, aiSym, aiSym, 0);
      return best.index;
    }

    function makeAiMove(){
      if(!aiEnabled || !isGameActive) return;
      if(currentPlayer !== aiSide) return;
      let chosen = null;
      const bcopy = board.slice();
      if(aiDifficulty === 'easy') chosen = aiEasyMove(bcopy);
      else if(aiDifficulty === 'medium') chosen = aiMediumMove(bcopy, aiSide);
      else if(aiDifficulty === 'hard') chosen = aiHardMove(bcopy, aiSide);
      else if(aiDifficulty === 'god') chosen = aiGodMove(bcopy, aiSide);
      else chosen = aiEasyMove(bcopy);
      if(chosen === null || typeof chosen === 'undefined'){
        const empt = emptyIndices(bcopy);
        if(empt.length === 0) return;
        chosen = empt[0];
      }
      const did = applyMove(chosen);
      playBubble();
      return did;
    }

    // ---------- URL mode handling ----------
    function getUrlParams(){
      const p = {};
      const q = window.location.search.replace(/^\?/, '');
      if(!q) return p;
      q.split('&').forEach(part => {
        if(!part) return;
        const [k, v] = part.split('=').map(s => decodeURIComponent(s || ''));
        if(k) p[k] = v || '';
      });
      return p;
    }
    function applyModeFromUrl(){
      const params = getUrlParams();
      const mode = (params.mode || '').toLowerCase();
      const playerChoice = (params.player || '').toUpperCase();
      if(playerChoice === 'X' || playerChoice === 'O') humanSide = playerChoice; else humanSide = 'X';
      if(mode === 'pvc'){
        currentMode = 'pvc';
        aiEnabled = true;
        if(aiPanel) aiPanel.classList.remove('hidden');
        if(toggleAiBtn) toggleAiBtn.textContent = 'Remove AI';
        aiSide = (humanSide === 'X') ? 'O' : 'X';
        if(params.aiSide && ['X','O'].includes(params.aiSide.toUpperCase())) aiSide = params.aiSide.toUpperCase();
        if(params.aiDiff && ['easy','medium','hard','god'].includes(params.aiDiff)) aiDifficulty = params.aiDiff;
        else aiDifficulty = 'easy';
        try {
          const diffRadio = document.querySelector(`input[name="aiDiff"][value="${aiDifficulty}"]`);
          if(diffRadio) diffRadio.checked = true;
          const sideRadio = document.querySelector(`input[name="aiSide"][value="${aiSide}"]`);
          if(sideRadio) sideRadio.checked = true;
        } catch(e){}
        if(aiBadge) aiBadge.textContent = `AI: on • ${aiDifficulty} • ${aiSide}`;
      } else {
        currentMode = 'pvp';
        aiEnabled = false;
        if(aiPanel) aiPanel.classList.add('hidden');
        if(toggleAiBtn) toggleAiBtn.textContent = 'Add AI';
        if(aiBadge) aiBadge.textContent = 'AI: off';
      }
    }

    // ---------- Init ----------
    function init(){
      try {
        loadScore();
        renderHistory();
        applyModeFromUrl();
        attachListeners();
        renderBoard();
        // If AI enabled and AI plays first (X), let it move
        if(aiEnabled && isGameActive && currentPlayer === aiSide){
          const delays = { easy: 220, medium: 340, hard: 480, god: 520 };
          setTimeout(()=> { if(isGameActive && currentPlayer === aiSide) makeAiMove(); }, delays[aiDifficulty] || 300);
        }
      } catch (e) {
        // swallow init errors but log so we don't break UI
        console.error('Init error', e);
      }
    }

    init();

    // expose a small debug API
    window.TTT = window.TTT || {};
    window.TTT.getState = () => ({ board: board.slice(), currentPlayer, isGameActive, aiEnabled, aiDifficulty, aiSide, humanSide, score });
    window.TTT.setAI = (on, diff='easy', side='O') => {
      aiEnabled = !!on; aiDifficulty = diff; aiSide = side;
      if(aiPanel) aiPanel.classList.toggle('hidden', !aiEnabled);
      if(toggleAiBtn) toggleAiBtn.textContent = aiEnabled ? 'Remove AI' : 'Add AI';
      if(aiBadge) aiBadge.textContent = `AI: ${aiEnabled ? 'on' : 'off'} • ${aiDifficulty} • ${aiSide}`;
    };
    window.TTT._clearHistory = clearHistory;
    window.TTT._clearWinningLine = clearWinningLine;

    // done DOMContentLoaded
  }); // end DOMContentLoaded
})(); // end wrapper