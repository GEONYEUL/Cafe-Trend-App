/**
 * Coffee Trend AI Dashboard — 서버
 * 
 * 아키텍처:
 * 1. YouTube Data API v3 → 커피/카페 관련 숏폼 수집
 * 2. Gemini AI → 트렌드 분석 및 마케팅 아이디어 생성
 * 3. Firebase Firestore → 분석 결과 저장 (선택적)
 * 4. Express.js → 정적 파일 서빙 + REST API
 */

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { google } = require('googleapis');
const { GoogleGenAI } = require('@google/genai');
const path = require('path');
const admin = require('firebase-admin');

const app = express();
const port = process.env.PORT || 3000;

// ===== Firebase Admin 초기화 =====
// 왜: 환경변수가 없으면 로컬 테스트 환경이므로 건너뛰기
if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_CLIENT_EMAIL) {
  try {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        // 왜: 환경변수에서는 줄바꿈이 리터럴 \\n 으로 들어오므로 실제 줄바꿈으로 변환
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      })
    });
    console.log('[Firebase] Admin SDK 초기화 성공');
  } catch (error) {
    console.error('[Firebase] 초기화 에러:', error.message);
  }
} else {
  console.log('[Firebase] 환경 변수가 없어 초기화되지 않았습니다. (테스트 환경)');
}

// ===== 미들웨어 설정 =====
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ===== API 클라이언트 초기화 =====
const youtube = google.youtube({
  version: 'v3',
  auth: process.env.YOUTUBE_API_KEY
});

// Gemini 클라이언트 초기화
let ai;
if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== '여기에_제미나이_API_키를_입력하세요') {
  ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  console.log('[Gemini] API 클라이언트 초기화 완료');
}

/**
 * 1주일 전 날짜를 ISO 문자열로 반환
 * 왜: YouTube 검색에서 최근 1주일 영상만 필터링하기 위함
 */
function getOneWeekAgoDate() {
  const date = new Date();
  date.setDate(date.getDate() - 7);
  return date.toISOString();
}

/**
 * 한글 포함 여부 확인
 * 왜: 외국 영상이 한국 지역 검색에도 나올 수 있어 강력 필터링
 * @param {string} text - 확인할 텍스트
 * @returns {boolean}
 */
function isKorean(text) {
  return /[가-힣]/.test(text || '');
}

// ===== 메인 API 엔드포인트 =====
app.get('/api/trends', async (req, res) => {
  try {
    console.log('[API] /api/trends 호출됨');

    // 사전 검증: API 키 확인
    if (!process.env.YOUTUBE_API_KEY || process.env.YOUTUBE_API_KEY === '여기에_유튜브_API_키를_입력하세요') {
      return res.status(400).json({ error: 'YouTube API 키가 설정되지 않았습니다. .env 파일을 확인해주세요.' });
    }
    if (!ai) {
      return res.status(400).json({ error: 'Gemini API 키가 설정되지 않았습니다. .env 파일을 확인해주세요.' });
    }

    // ===== STEP 1: YouTube 숏폼 데이터 수집 =====
    const keywords = [
      '한국 카페 #shorts',
      '국내 커피 트렌드 #shorts',
      '한국 카페 브이로그 #shorts'
    ];
    let allVideos = [];

    console.log('[YouTube] 데이터 수집 시작...');

    for (const keyword of keywords) {
      try {
        const response = await youtube.search.list({
          part: ['snippet'],
          q: keyword,
          maxResults: 15, // 왜: 한글 필터링으로 걸러질 것을 대비해 넉넉하게 수집
          type: ['video'],
          videoDuration: 'short', // 4분 미만 (숏폼 위주)
          regionCode: 'KR',
          relevanceLanguage: 'ko',
          publishedAfter: getOneWeekAgoDate(),
          order: 'viewCount'
        });

        if (response.data.items) {
          const videos = response.data.items
            .filter(item => {
              // 왜: snippet 데이터가 불완전할 수 있어 안전 체크
              if (!item.id || !item.id.videoId || !item.snippet) return false;
              return isKorean(item.snippet.title) || isKorean(item.snippet.channelTitle);
            })
            .map(item => {
              // 왜: thumbnails 중 high가 없을 수 있어 fallback 체인 적용
              const thumbs = item.snippet.thumbnails || {};
              const thumbnailUrl = (thumbs.high && thumbs.high.url)
                || (thumbs.medium && thumbs.medium.url)
                || (thumbs.default && thumbs.default.url)
                || '';

              return {
                videoId: item.id.videoId,
                title: item.snippet.title || '제목 없음',
                description: item.snippet.description || '',
                channelTitle: item.snippet.channelTitle || '알 수 없는 채널',
                thumbnail: thumbnailUrl,
                url: `https://www.youtube.com/watch?v=${item.id.videoId}`
              };
            });
          allVideos = allVideos.concat(videos);
        }
      } catch (ytError) {
        // 왜: 한 키워드 실패가 전체를 중단시키면 안 된다
        console.error(`[YouTube] 키워드 "${keyword}" 검색 실패:`, ytError.message);
      }
    }

    // 중복 제거 및 상위 10개 추출
    const uniqueVideosMap = new Map();
    allVideos.forEach(v => uniqueVideosMap.set(v.videoId, v));
    let finalVideos = Array.from(uniqueVideosMap.values()).slice(0, 10);

    console.log(`[YouTube] 총 ${finalVideos.length}개 고유 영상 수집 완료`);

    // ===== STEP 2: 조회수 통계 보강 =====
    if (finalVideos.length > 0) {
      try {
        const videoIds = finalVideos.map(v => v.videoId).join(',');
        const statsResponse = await youtube.videos.list({
          part: ['statistics'],
          id: videoIds
        });

        if (statsResponse.data.items) {
          const statsMap = new Map();
          statsResponse.data.items.forEach(item => {
            // 왜: viewCount가 없는 비공개 영상도 있을 수 있다
            const viewCount = item.statistics && item.statistics.viewCount;
            if (viewCount !== undefined) {
              statsMap.set(item.id, viewCount);
            }
          });

          finalVideos = finalVideos.map(v => {
            const views = parseInt(statsMap.get(v.videoId) || '0', 10);
            let formattedViews;
            if (views >= 10000) {
              formattedViews = Math.floor(views / 10000) + '만회';
            } else if (views >= 1000) {
              formattedViews = (views / 1000).toFixed(1) + '천회';
            } else {
              formattedViews = views.toLocaleString() + '회';
            }
            return { ...v, viewCount: formattedViews, rawViewCount: views };
          });

          // 조회수 높은 순 정렬
          finalVideos.sort((a, b) => b.rawViewCount - a.rawViewCount);
        }
      } catch (statsError) {
        console.error('[YouTube] 통계 수집 실패 (계속 진행):', statsError.message);
        // 왜: 통계 실패해도 영상 목록은 보여줄 수 있으므로 중단하지 않는다
      }
    }

    // 영상이 하나도 없으면 빈 결과 반환
    if (finalVideos.length === 0) {
      console.log('[API] 수집된 영상이 없습니다.');
      return res.json({
        summary: ['최근 1주일간 수집된 숏폼 영상이 없습니다.'],
        marketingIdeas: [],
        videos: []
      });
    }

    // ===== STEP 3: Gemini AI 트렌드 분석 =====
    const contextText = finalVideos
      .map((v, i) => `[영상 ${i + 1}] 제목: ${v.title} / 설명: ${v.description}`)
      .join('\n');

    const prompt = `
다음은 최근 1주일간 유튜브에서 조회수가 높았던 '커피/카페 관련 숏폼 영상'들의 데이터입니다.
이 데이터를 바탕으로 다음 두 가지를 작성해주세요.

데이터:
${contextText}

요청 사항:
1. 현재 커피/카페 트렌드를 정확히 파악하여 "3줄 요약"으로 작성해주세요.
2. 이 트렌드를 바탕으로 카페나 브랜드가 실제로 시도해 볼 만한 "창의적인 마케팅 콘텐츠 아이디어" 2가지를 제안해주세요. 먼저 '왜 이 아이디어가 현재 트렌드에 부합하는지' 깊이 있게 분석한 뒤, '구체적인 실행 방안'을 작성해주세요.

응답 형식은 반드시 다음과 같이 JSON 형태로만 반환해주세요. 다른 텍스트는 포함하지 마세요.
{
  "summary": ["첫번째 요약", "두번째 요약", "세번째 요약"],
  "marketingIdeas": [
    {
      "title": "아이디어 1 제목",
      "analysis": "해당 아이디어에 대한 깊이 있는 트렌드 분석 (3~4문장)",
      "actionPlan": "구체적인 실행 방안 및 콘텐츠 기획안 (3~4문장)"
    },
    {
      "title": "아이디어 2 제목",
      "analysis": "...",
      "actionPlan": "..."
    }
  ]
}
`;

    console.log('[Gemini] 트렌드 분석 요청 시작...');

    /**
     * Gemini API 호출 (재시도 로직 포함)
     * 왜: 503 과부하 에러가 일시적이므로 재시도하면 성공할 확률이 높다.
     * - 최대 2회 재시도 (총 3회 시도)
     * - 재시도 간격 3초
     * - 메인 모델 실패 시 fallback 모델로 전환
     */
    const MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    const MAX_RETRIES = 2;
    const RETRY_DELAY_MS = 3000;

    let aiResult;
    let aiSuccess = false;

    for (const modelName of MODELS) {
      if (aiSuccess) break;

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        try {
          if (attempt > 0) {
            console.log(`[Gemini] ${modelName} 재시도 ${attempt}/${MAX_RETRIES} (${RETRY_DELAY_MS / 1000}초 대기)...`);
            await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
          }

          console.log(`[Gemini] 모델 '${modelName}' 호출 중... (시도 ${attempt + 1}/${MAX_RETRIES + 1})`);
          const aiResponse = await ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              responseMimeType: 'application/json',
            }
          });

          const aiText = aiResponse.text;
          console.log(`[Gemini] '${modelName}' 응답 수신 완료`);

          // JSON 파싱
          try {
            aiResult = JSON.parse(aiText);
          } catch (jsonError) {
            console.error('[Gemini] JSON 파싱 실패. 마크다운 블록에서 추출 시도...');
            // 왜: Gemini가 ```json ... ``` 마크다운 블록으로 감쌀 수 있다
            const jsonMatch = aiText.match(/```json\s*([\s\S]*?)```/) || aiText.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
              const extracted = jsonMatch[1] || jsonMatch[0];
              aiResult = JSON.parse(extracted);
              console.log('[Gemini] 마크다운 블록에서 JSON 추출 성공');
            } else {
              throw new Error('AI 응답에서 유효한 JSON을 찾을 수 없습니다.');
            }
          }

          aiSuccess = true;
          break; // 성공 시 재시도 루프 탈출

        } catch (retryError) {
          const is503 = retryError.message && retryError.message.includes('503');
          const isUnavailable = retryError.message && retryError.message.includes('UNAVAILABLE');

          if ((is503 || isUnavailable) && attempt < MAX_RETRIES) {
            console.warn(`[Gemini] ${modelName} 일시적 과부하 (503). 재시도 예정...`);
            continue;
          }

          console.error(`[Gemini] ${modelName} 최종 실패:`, retryError.message);
          break; // 이 모델은 포기하고 다음 fallback 모델 시도
        }
      }
    }

    // 모든 모델 실패 시 fallback 결과
    if (!aiSuccess) {
      console.error('[Gemini] 모든 모델 실패. 영상 데이터만 표시합니다.');
      aiResult = {
        summary: ['AI 분석 서버가 일시적으로 과부하 상태입니다. 잠시 후 다시 시도해주세요.', '아래 영상 데이터를 직접 참고해주세요.'],
        marketingIdeas: []
      };
    }

    // ===== STEP 4: Firebase Firestore 저장 =====
    if (admin.apps.length > 0) {
      try {
        const db = admin.firestore();
        await db.collection('trends').add({
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          summary: aiResult.summary || [],
          marketingIdeas: aiResult.marketingIdeas || [],
          videoKeywords: keywords,
          topVideoIds: finalVideos.map(v => v.videoId)
        });
        console.log('[Firebase] 분석 결과 Firestore 저장 완료');
      } catch (dbError) {
        // 왜: DB 저장 실패는 사용자 응답에 영향을 주면 안 된다
        console.error('[Firebase] 데이터 저장 실패 (계속 진행):', dbError.message);
      }
    }

    // ===== 최종 응답 =====
    // 왜: rawViewCount는 내부 정렬용이므로 클라이언트에 전송할 필요 없다
    const cleanedVideos = finalVideos.map(({ rawViewCount, ...rest }) => rest);

    res.json({
      summary: aiResult.summary || [],
      marketingIdeas: aiResult.marketingIdeas || [],
      videos: cleanedVideos
    });

    console.log('[API] /api/trends 응답 완료');

  } catch (error) {
    console.error('[오류] /api/trends 처리 중 예외 발생:', error.message);
    // 왜: 스택 트레이스를 클라이언트에 노출하면 보안 위험이므로 메시지만 전달
    res.status(500).json({
      error: '서버 내부 오류가 발생했습니다. 잠시 후 다시 시도해주세요.'
    });
  }
});

// ===== 헬스체크 엔드포인트 =====
// 왜: Vercel이나 모니터링 도구에서 서버 상태를 확인할 때 사용
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    firebase: admin.apps.length > 0 ? 'connected' : 'not configured'
  });
});

// ===== 서버 시작 =====
// 왜: Vercel에서는 listen하면 안 되고, module.exports로 내보내야 한다
if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`[서버 시작] http://localhost:${port} 에서 대시보드가 실행 중입니다.`);
  });
}

module.exports = app;
