(function(){
  const AUTH_KEY = 'BMU_AUTH_TOKEN_V1';
  const EMAIL_KEY = 'BMU_AUTH_EMAIL_V1';
  const STUDENT_KEY = 'BMU_STUDENT_INFO_V1';

  window.getParam = function(name){
    const url = new URL(window.location.href);
    return url.searchParams.get(name) || '';
  };

  // ===== apiGet (JSONP) có tự thử lại + chẩn đoán kết nối =====
  const RETRY_SAFE = ['init-register','init-attendance','program-status','check-registration','check-attendance'];

  function sleepMs(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }

  function apiGetOnce(action, params, timeoutMs){
    return new Promise(function(resolve, reject){
      if (!window.BMU_CONFIG || !window.BMU_CONFIG.API_URL || window.BMU_CONFIG.API_URL.indexOf('DAN_LINK') !== -1) {
        reject(new Error(
          'Chưa cấu hình API_URL trong assets/config.js. Config hiện tại: ' +
          JSON.stringify(window.BMU_CONFIG || null)
        ));
        return;
      }

      const callbackName = 'BMU_CB_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
      const script = document.createElement('script');
      const url = new URL(window.BMU_CONFIG.API_URL);

      params = params || {};
      params.mode = 'api';
      params.action = action;
      params.callback = callbackName;
      params._t = Date.now(); // chống cache trình duyệt/mạng khi thử lại

      Object.keys(params).forEach(function(key){
        url.searchParams.set(key, params[key] == null ? '' : String(params[key]));
      });

      let done = false;
      const timer = setTimeout(function(){
        if (done) return;
        cleanup();
        const e = new Error('Hết thời gian chờ khi gọi Apps Script API.');
        e.kind = 'timeout';
        reject(e);
      }, timeoutMs || 60000);

      window[callbackName] = function(data){
        if (done) return;
        cleanup();
        resolve(data);
      };

      script.onerror = function(){
        if (done) return;
        cleanup();
        const e = new Error('NETWORK');
        e.kind = 'network';
        reject(e);
      };

      function cleanup(){
        done = true;
        clearTimeout(timer);
        try { delete window[callbackName]; } catch(e) { window[callbackName] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }

      script.src = url.toString();
      document.body.appendChild(script);
    });
  }

  // Kiểm tra 1 địa chỉ có truy cập được không (không đọc nội dung, chỉ cần kết nối được)
  function pingNoCors(url, ms){
    return new Promise(function(resolve){
      let finished = false;
      const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      const t = setTimeout(function(){
        if (finished) return;
        finished = true;
        if (ctrl) { try { ctrl.abort(); } catch(e){} }
        resolve(false);
      }, ms);
      try {
        fetch(url, { mode: 'no-cors', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
          .then(function(){ if (finished) return; finished = true; clearTimeout(t); resolve(true); })
          .catch(function(){ if (finished) return; finished = true; clearTimeout(t); resolve(false); });
      } catch(e) { finished = true; clearTimeout(t); resolve(false); }
    });
  }

  async function buildNetworkErrorMessage(){
    const r = await Promise.all([
      pingNoCors('https://www.gstatic.com/generate_204', 4000),
      pingNoCors('https://script.google.com/', 4000),
      pingNoCors('https://script.googleusercontent.com/', 4000)
    ]);
    const ok = function(v){ return v ? 'OK' : 'KHÔNG TRUY CẬP ĐƯỢC'; };
    let now = '';
    try { now = new Date().toLocaleString('vi-VN'); } catch(e) {}
    const diag = '[Internet: ' + ok(r[0]) + '; script.google.com: ' + ok(r[1]) +
                 '; script.googleusercontent.com: ' + ok(r[2]) + (now ? '; Giờ trên máy: ' + now : '') + ']';
    let hint;
    if (!r[0]) {
      hint = 'Điện thoại đang không có Internet ổn định. Hãy bật lại Wi-Fi/4G rồi tải lại trang.';
    } else if (!r[1] || !r[2]) {
      hint = 'Mạng hoặc thiết bị đang chặn dịch vụ Google Apps Script (thường do VPN, Private DNS, ứng dụng chặn quảng cáo hoặc tường lửa Wi-Fi). Hãy tắt VPN/DNS riêng/chặn quảng cáo hoặc chuyển sang 4G rồi tải lại trang.';
    } else {
      hint = 'Máy chủ có thể đang quá tải hoặc ngày giờ trên máy bị sai. Hãy bật "Ngày & giờ tự động" rồi tải lại trang sau ít phút.';
    }
    return 'Không kết nối được tới máy chủ điểm danh. ' + hint + ' ' + diag;
  }

  window.apiGet = async function(action, params, timeoutMs){
    const attempts = RETRY_SAFE.indexOf(action) !== -1 ? 3 : 1; // chỉ tự thử lại các thao tác an toàn
    for (let i = 0; i < attempts; i++){
      try {
        return await apiGetOnce(action, Object.assign({}, params || {}), timeoutMs);
      } catch (e) {
        if (e.kind !== 'network') throw e;
        if (i < attempts - 1) { await sleepMs(i === 0 ? 800 : 2000); continue; }
        const err = new Error(await buildNetworkErrorMessage());
        err.kind = 'network';
        throw err;
      }
    }
  };

  window.apiPost = function(action, data, timeoutMs){
    return new Promise(function(resolve){
      if (!window.BMU_CONFIG || !window.BMU_CONFIG.API_URL || window.BMU_CONFIG.API_URL.indexOf('DAN_LINK') !== -1) {
        resolve({
          ok: false,
          message: 'Chưa cấu hình API_URL trong assets/config.js. Config hiện tại: ' +
            JSON.stringify(window.BMU_CONFIG || null)
        });
        return;
      }

      const iframeName = 'BMU_POST_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
      const iframe = document.createElement('iframe');
      iframe.name = iframeName;
      iframe.style.display = 'none';
      document.body.appendChild(iframe);

      const form = document.createElement('form');
      form.method = 'POST';
      form.action = window.BMU_CONFIG.API_URL;
      form.target = iframeName;
      form.style.display = 'none';
      const requestId = 'REQ_' + Date.now() + '_' + Math.floor(Math.random() * 1000000);
      appendInput(form, 'action', action);
      appendInput(form, 'requestId', requestId);

      Object.keys(data || {}).forEach(function(key){
        appendInput(form, key, data[key]);
      });

      let finished = false;
      const timer = setTimeout(function(){
        if (finished) return;
        cleanup();
        resolve({ok:false, timeout:true, requestId: requestId, message:'Hết thời gian chờ phản hồi từ Apps Script. RequestID: ' + requestId + '. Hãy kiểm tra sheet BACKEND_LOG trong file tổng.'});
      }, timeoutMs || 180000);

      function receiveMessage(event){
        if (finished) return;
        // Chỉ nhận tin nhắn từ Google (bỏ qua tin nhắn của trình duyệt/extension/in-app browser)
        const origin = String(event.origin || '');
        if (!/(^https:\/\/script\.google\.com$)|(\.googleusercontent\.com$)|(^https:\/\/script\.googleusercontent\.com$)/.test(origin)) return;
        let res = event.data;
        try {
          for (let i = 0; i < 3 && typeof res === 'string'; i++) res = JSON.parse(res);
        } catch(e) { return; }
        if (!res || typeof res !== 'object') return;
        // Phải đúng requestId của lần gửi này
        if (res.requestId && res.requestId !== requestId) return;
        if (!res.requestId && typeof res.ok !== 'boolean') return;
        cleanup();
        resolve(res);
      }

      function cleanup(){
        finished = true;
        clearTimeout(timer);
        window.removeEventListener('message', receiveMessage);
        setTimeout(function(){
          if (form.parentNode) form.parentNode.removeChild(form);
          if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
        }, 200);
      }

      window.addEventListener('message', receiveMessage);
      document.body.appendChild(form);
      form.submit();
    });
  };

  function appendInput(form, name, value){
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value == null ? '' : String(value);
    form.appendChild(input);
  }

  window.saveAuth = function(token, email, student){
    localStorage.setItem(AUTH_KEY, token || '');
    localStorage.setItem(EMAIL_KEY, email || '');
    localStorage.setItem(STUDENT_KEY, JSON.stringify(student || {}));
  };

  window.getAuth = function(){
    let student = {};
    try { student = JSON.parse(localStorage.getItem(STUDENT_KEY) || '{}'); } catch(e) {}
    return {
      token: localStorage.getItem(AUTH_KEY) || '',
      email: localStorage.getItem(EMAIL_KEY) || '',
      student: student
    };
  };

  window.clearAuth = function(){
    localStorage.removeItem(AUTH_KEY);
    localStorage.removeItem(EMAIL_KEY);
    localStorage.removeItem(STUDENT_KEY);
  };

  window.esc = function(str){
    return String(str == null ? '' : str)
      .replace(/&/g,'&amp;')
      .replace(/</g,'&lt;')
      .replace(/>/g,'&gt;')
      .replace(/"/g,'&quot;')
      .replace(/'/g,'&#039;');
  };

  window.initials = function(name){
    if (!name) return '?';
    const parts = String(name).trim().split(/\s+/);
    return (parts[parts.length - 1] || '?').charAt(0).toUpperCase();
  };

  window.setBtnLoading = function(btn, text){
    if (!btn) return;
    btn.disabled = true;
    btn.dataset.oldText = btn.innerHTML;
    btn.innerHTML = '<span class="spinner"></span>' + (text || 'Đang xử lý...');
  };

  window.resetBtn = function(btn){
    if (!btn) return;
    btn.disabled = false;
    if (btn.dataset.oldText) btn.innerHTML = btn.dataset.oldText;
  };

  window.showToast = function(message, type){
    type = type || 'info';
    let box = document.getElementById('bmuToast');
    if (!box) {
      box = document.createElement('div');
      box.id = 'bmuToast';
      box.className = 'toast-box';
      document.body.appendChild(box);
    }
    box.className = 'toast-box ' + type;
    box.innerHTML = '<div class="toast-content">' + esc(message || '') + '</div>';
    box.classList.add('show');
    clearTimeout(box._timer);
    box._timer = setTimeout(function(){ box.classList.remove('show'); }, 4500);
  };

  window.showPopup = function(title, message, type){
    type = type || 'info';
    let overlay = document.getElementById('bmuModalOverlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'bmuModalOverlay';
      overlay.className = 'modal-overlay';
      overlay.innerHTML = '<div class="modal-card"><div id="bmuModalIcon" class="modal-icon"></div><h2 id="bmuModalTitle"></h2><p id="bmuModalMsg"></p><button class="btn" id="bmuModalBtn">Đóng</button></div>';
      document.body.appendChild(overlay);
      overlay.querySelector('#bmuModalBtn').addEventListener('click', function(){ overlay.classList.remove('show'); });
      overlay.addEventListener('click', function(e){ if (e.target === overlay) overlay.classList.remove('show'); });
    }
    const icon = overlay.querySelector('#bmuModalIcon');
    icon.className = 'modal-icon ' + type;
    icon.textContent = type === 'success' ? '✅' : (type === 'danger' ? '⚠️' : 'ℹ️');
    overlay.querySelector('#bmuModalTitle').textContent = title || 'Thông báo';
    overlay.querySelector('#bmuModalMsg').textContent = message || '';
    overlay.classList.add('show');
  };

})();
