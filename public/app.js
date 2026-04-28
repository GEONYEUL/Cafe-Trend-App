/**
 * Coffee Trend AI Dashboard — 프론트엔드 로직
 * 
 * 왜 이렇게 짰는지:
 * - XSS 방지를 위해 모든 동적 텍스트는 textContent로 삽입
 * - 중복 호출 방지를 위해 isFetching 플래그 사용
 * - 다단계 로딩 UI로 장시간 대기 시 사용자 이탈 방지
 * - 카드 등장 시 순차 애니메이션으로 시각적 피드백 강화
 */

document.addEventListener('DOMContentLoaded', () => {
  // DOM 요소 캐싱
  const loadingEl = document.getElementById('loading');
  const errorBox = document.getElementById('errorBox');
  const errorText = document.getElementById('errorText');
  const dashboardContent = document.getElementById('dashboardContent');
  const summaryList = document.getElementById('summaryList');
  const ideaList = document.getElementById('ideaList');
  const videoGrid = document.getElementById('videoGrid');
  const refreshBtn = document.getElementById('refreshBtn');
  const retryBtn = document.getElementById('retryBtn');

  // 로딩 단계 요소
  const step1 = document.getElementById('step1');
  const step2 = document.getElementById('step2');
  const step3 = document.getElementById('step3');

  // 왜: API가 10~20초 걸리므로 중복 호출을 막아야 한다
  let isFetching = false;

  /**
   * 로딩 단계 UI 업데이트
   * @param {number} activeStep - 현재 진행 단계 (1~3)
   */
  function updateLoadingStep(activeStep) {
    const steps = [step1, step2, step3];
    steps.forEach((el, i) => {
      // 이전 단계는 '완료' 상태, 현재 단계는 '활성' 상태
      const dot = el.querySelector('span');
      if (i + 1 < activeStep) {
        el.classList.remove('active');
        el.classList.add('done');
        if (dot) dot.classList.replace('bg-gray-300', 'bg-green-500');
      } else if (i + 1 === activeStep) {
        el.classList.add('active');
        el.classList.remove('done');
        if (dot) dot.classList.replace('bg-gray-300', 'bg-deep-brown');
      }
    });
  }

  /**
   * XSS 방지를 위한 텍스트 이스케이프 함수
   * 왜: innerHTML에 유저 생성 콘텐츠를 넣으면 스크립트 주입 공격이 가능하다.
   * 
   * @param {string} str - 이스케이프할 문자열
   * @returns {string} 안전하게 이스케이프된 문자열
   */
  function escapeHTML(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  /**
   * 트렌드 데이터 가져오기
   * 왜 try/catch를 이중으로 쓰는가:
   * - 서버가 HTML 에러 페이지를 반환할 수도 있어서 JSON 파싱 단계를 분리
   */
  async function fetchTrends() {
    // 중복 호출 방지
    if (isFetching) {
      console.log('[경고] 이미 데이터를 불러오는 중입니다.');
      return;
    }

    isFetching = true;
    refreshBtn.classList.add('btn-loading');

    try {
      // UI 초기화
      loadingEl.classList.remove('hidden');
      errorBox.classList.add('hidden');
      dashboardContent.classList.add('hidden');
      summaryList.innerHTML = '';
      ideaList.innerHTML = '';
      videoGrid.innerHTML = '';

      // 1단계: YouTube 데이터 수집
      updateLoadingStep(1);
      console.log('[앱] 데이터 요청 시작...');

      const response = await fetch('/api/trends');

      // 2단계: AI 분석 (서버에서 처리 중)
      updateLoadingStep(2);

      // 왜: 서버가 JSON이 아닌 HTML을 반환할 수 있어 안전하게 파싱
      let data;
      try {
        data = await response.json();
      } catch (parseError) {
        console.error('[오류] 서버 응답 JSON 파싱 실패:', parseError);
        throw new Error('서버 응답을 처리할 수 없습니다. 잠시 후 다시 시도해주세요.');
      }

      if (!response.ok) {
        throw new Error(data.error || `서버 오류가 발생했습니다. (HTTP ${response.status})`);
      }

      // 3단계: 대시보드 렌더링
      updateLoadingStep(3);
      console.log('[앱] 데이터 수신 완료:', data);

      // 짧은 딜레이로 3단계 표시를 보여준 후 렌더링
      await new Promise(resolve => setTimeout(resolve, 400));
      renderDashboard(data);

    } catch (error) {
      console.error('[앱] Fetch Error:', error);
      showError(error.message);
    } finally {
      isFetching = false;
      refreshBtn.classList.remove('btn-loading');
    }
  }

  /**
   * 대시보드 렌더링
   * 왜 escapeHTML을 쓰는가:
   * - YouTube 제목이나 AI 응답에 악의적 스크립트가 포함될 수 있다
   * 
   * @param {Object} data - API 응답 데이터
   */
  function renderDashboard(data) {
    // ===== 1. 트렌드 요약 렌더링 =====
    if (data.summary && data.summary.length > 0) {
      data.summary.forEach((item, index) => {
        const li = document.createElement('li');
        li.className = 'flex items-start gap-5 animate-fade-in-up';
        // 왜: 순차적으로 나타나는 효과를 주기 위해 delay 적용
        li.style.animationDelay = `${index * 120}ms`;
        li.innerHTML = `
          <div class="flex-shrink-0 w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center font-bold text-gray-500 mt-1">${index + 1}</div>
          <p class="text-gray-600 text-lg leading-[1.8] flex-1 break-keep">${escapeHTML(item)}</p>
        `;
        summaryList.appendChild(li);
      });
    } else {
      summaryList.innerHTML = '<li class="text-gray-400">데이터가 없습니다.</li>';
    }

    // ===== 2. 마케팅 아이디어 렌더링 =====
    if (data.marketingIdeas && data.marketingIdeas.length > 0) {
      data.marketingIdeas.forEach((item, index) => {
        const li = document.createElement('li');
        li.className = 'border-l-2 border-gray-100 pl-6 pb-2 relative animate-fade-in-up';
        li.style.animationDelay = `${(index + 3) * 120}ms`;

        if (typeof item === 'object' && item.title) {
          li.innerHTML = `
            <div class="absolute left-[-5px] top-3 w-2 h-2 rounded-full bg-deep-brown"></div>
            <h3 class="text-xl font-bold text-gray-900 mb-6">${escapeHTML(item.title)}</h3>
            
            <div class="mb-8">
              <p class="text-xs font-bold text-gray-400 uppercase tracking-[0.15em] mb-3">Analysis</p>
              <p class="text-gray-600 text-[1.05rem] leading-[1.85] break-keep">${escapeHTML(item.analysis)}</p>
            </div>
            
            <div>
              <p class="text-xs font-bold text-gray-400 uppercase tracking-[0.15em] mb-3">Action Plan</p>
              <p class="text-gray-800 text-[1.05rem] font-medium leading-[1.85] break-keep">${escapeHTML(item.actionPlan)}</p>
            </div>
          `;
        } else {
          // Fallback: 문자열로 온 경우
          li.innerHTML = `
            <div class="absolute left-[-5px] top-3 w-2 h-2 rounded-full bg-deep-brown"></div>
            <p class="text-gray-600 text-[1.05rem] leading-[1.85] font-medium">${escapeHTML(typeof item === 'string' ? item : JSON.stringify(item))}</p>
          `;
        }
        ideaList.appendChild(li);
      });
    } else {
      ideaList.innerHTML = '<li class="text-gray-400">데이터가 없습니다.</li>';
    }

    // ===== 3. 비디오 카드 렌더링 =====
    if (data.videos && data.videos.length > 0) {
      data.videos.forEach((video, index) => {
        const card = document.createElement('a');
        card.href = video.url || '#';
        card.target = '_blank';
        card.rel = 'noopener noreferrer';
        card.className = 'video-card bg-white rounded-2xl shadow-minimal hover-minimal flex flex-col group cursor-pointer block border border-transparent hover:border-gray-100 overflow-hidden animate-fade-in-up';
        card.style.animationDelay = `${index * 80}ms`;

        // 왜: thumbnails.high가 없을 수 있어 fallback 체인 적용
        const thumbnailUrl = video.thumbnail || '';

        card.innerHTML = `
          <div class="thumbnail-container relative aspect-[9/16] bg-gray-100 w-full">
            <img 
              src="${escapeHTML(thumbnailUrl)}" 
              alt="${escapeHTML(video.title)}" 
              class="w-full h-full object-cover"
              loading="lazy"
              onerror="this.src='data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 400 700%22><rect fill=%22%23f3f4f6%22 width=%22400%22 height=%22700%22/><text x=%2250%25%22 y=%2250%25%22 dominant-baseline=%22middle%22 text-anchor=%22middle%22 fill=%22%239ca3af%22 font-size=%2220%22>No Image</text></svg>'"
            >
            <div class="absolute inset-0 bg-black/5 group-hover:bg-black/0 transition-colors duration-500"></div>
            <div class="absolute bottom-3 right-3 bg-white/90 backdrop-blur-sm text-gray-900 text-xs px-2.5 py-1 rounded-md font-semibold tracking-wide">Shorts</div>
          </div>
          <div class="p-6 flex-1 flex flex-col">
            <h3 class="font-bold text-gray-900 text-base leading-snug line-clamp-2 mb-3 group-hover:text-deep-brown transition-colors">${escapeHTML(video.title)}</h3>
            <p class="text-sm text-gray-500 font-medium mb-1">${escapeHTML(video.channelTitle)}</p>
            ${video.viewCount 
              ? `<p class="view-badge mt-auto w-fit">🔥 ${escapeHTML(video.viewCount)}</p>` 
              : '<p class="text-xs text-gray-400 mt-auto">조회수 정보 없음</p>'}
          </div>
        `;
        videoGrid.appendChild(card);
      });
    } else {
      videoGrid.innerHTML = '<div class="col-span-full py-16 text-center text-gray-400">비디오 데이터가 없습니다.</div>';
    }

    // 로딩 숨기고 대시보드 표시
    loadingEl.classList.add('hidden');
    dashboardContent.classList.remove('hidden');
  }

  /**
   * 에러 메시지 표시
   * @param {string} msg - 에러 메시지
   */
  function showError(msg) {
    loadingEl.classList.add('hidden');
    errorText.textContent = msg;
    errorBox.classList.remove('hidden');
    // 왜: 흔들림 애니메이션으로 에러 발생을 시각적으로 강조
    errorBox.classList.add('animate-shake');
    setTimeout(() => errorBox.classList.remove('animate-shake'), 500);
  }

  // 이벤트 바인딩
  refreshBtn.addEventListener('click', fetchTrends);
  // 왜: 에러 상태에서도 쉽게 재시도할 수 있는 버튼 제공
  if (retryBtn) {
    retryBtn.addEventListener('click', fetchTrends);
  }

  // 초기 로드
  fetchTrends();
});
