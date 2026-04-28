document.addEventListener('DOMContentLoaded', () => {
  const loadingEl = document.getElementById('loading');
  const errorBox = document.getElementById('errorBox');
  const errorText = document.getElementById('errorText');
  const dashboardContent = document.getElementById('dashboardContent');
  
  const summaryList = document.getElementById('summaryList');
  const ideaList = document.getElementById('ideaList');
  const videoGrid = document.getElementById('videoGrid');
  const refreshBtn = document.getElementById('refreshBtn');

  // 데이터 가져오기 함수
  async function fetchTrends() {
    try {
      loadingEl.classList.remove('hidden');
      errorBox.classList.add('hidden');
      dashboardContent.classList.add('hidden');
      
      summaryList.innerHTML = '';
      ideaList.innerHTML = '';
      videoGrid.innerHTML = '';

      console.log('데이터 요청 시작...');
      const response = await fetch('/api/trends');
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || '서버 응답 오류가 발생했습니다.');
      }

      console.log('데이터 수신 완료:', data);
      renderDashboard(data);

    } catch (error) {
      console.error('Fetch Error:', error);
      showError(error.message);
    }
  }

  // 화면에 데이터 렌더링
  function renderDashboard(data) {
    // 1. 요약 렌더링
    if (data.summary && data.summary.length > 0) {
      data.summary.forEach((item, index) => {
        const li = document.createElement('li');
        li.className = 'flex items-start gap-5';
        li.innerHTML = `
          <div class="flex-shrink-0 w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center font-bold text-gray-500 mt-1">${index + 1}</div>
          <p class="text-gray-600 text-lg leading-[1.8] flex-1 break-keep">${item}</p>
        `;
        summaryList.appendChild(li);
      });
    } else {
      summaryList.innerHTML = '<li class="text-gray-400">데이터가 없습니다.</li>';
    }

    // 2. 마케팅 아이디어 렌더링
    if (data.marketingIdeas && data.marketingIdeas.length > 0) {
      data.marketingIdeas.forEach((item) => {
        const li = document.createElement('li');
        li.className = 'border-l-2 border-gray-100 pl-6 pb-2 relative';
        
        if (typeof item === 'object') {
          li.innerHTML = `
            <div class="absolute left-[-5px] top-3 w-2 h-2 rounded-full bg-deep-brown"></div>
            <h3 class="text-xl font-bold text-gray-900 mb-6">${item.title}</h3>
            
            <div class="mb-8">
              <p class="text-xs font-bold text-gray-400 uppercase tracking-[0.15em] mb-3">Analysis</p>
              <p class="text-gray-600 text-[1.05rem] leading-[1.85] break-keep">${item.analysis}</p>
            </div>
            
            <div>
              <p class="text-xs font-bold text-gray-400 uppercase tracking-[0.15em] mb-3">Action Plan</p>
              <p class="text-gray-800 text-[1.05rem] font-medium leading-[1.85] break-keep">${item.actionPlan}</p>
            </div>
          `;
        } else {
          // Fallback
          li.innerHTML = `
            <div class="absolute left-[-5px] top-3 w-2 h-2 rounded-full bg-deep-brown"></div>
            <p class="text-gray-600 text-[1.05rem] leading-[1.85] font-medium">${item}</p>
          `;
        }
        ideaList.appendChild(li);
      });
    } else {
      ideaList.innerHTML = '<li class="text-gray-400">데이터가 없습니다.</li>';
    }

    // 3. 비디오 렌더링 (URL 포함)
    if (data.videos && data.videos.length > 0) {
      data.videos.forEach(video => {
        const card = document.createElement('a');
        card.href = video.url;
        card.target = "_blank";
        card.rel = "noopener noreferrer";
        // 미니멀 카드 스타일
        card.className = 'video-card bg-white rounded-2xl shadow-minimal hover-minimal flex flex-col group cursor-pointer block border border-transparent hover:border-gray-100 overflow-hidden';
        
        card.innerHTML = `
          <div class="thumbnail-container relative aspect-[9/16] bg-gray-100 w-full">
            <img src="${video.thumbnail}" alt="${video.title}" class="w-full h-full object-cover">
            <div class="absolute inset-0 bg-black/5 group-hover:bg-black/0 transition-colors duration-500"></div>
            <div class="absolute bottom-3 right-3 bg-white/90 backdrop-blur-sm text-gray-900 text-xs px-2.5 py-1 rounded-md font-semibold tracking-wide">Shorts</div>
          </div>
          <div class="p-6 flex-1 flex flex-col">
            <h3 class="font-bold text-gray-900 text-base leading-snug line-clamp-2 mb-3 group-hover:text-deep-brown transition-colors">${video.title}</h3>
            <p class="text-sm text-gray-500 font-medium mb-1">${video.channelTitle}</p>
            ${video.viewCount ? `<p class="text-xs font-bold text-red-500 mb-auto tracking-wide">조회수 ${video.viewCount}</p>` : `<p class="text-xs text-gray-400 mb-auto">조회수 정보 없음</p>`}
          </div>
        `;
        videoGrid.appendChild(card);
      });
    } else {
      videoGrid.innerHTML = '<div class="col-span-full py-16 text-center text-gray-400">비디오 데이터가 없습니다.</div>';
    }

    loadingEl.classList.add('hidden');
    dashboardContent.classList.remove('hidden');
  }

  function showError(msg) {
    loadingEl.classList.add('hidden');
    errorText.textContent = msg;
    errorBox.classList.remove('hidden');
  }

  refreshBtn.addEventListener('click', fetchTrends);
  fetchTrends();
});
