require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { google } = require('googleapis');
const { GoogleGenAI } = require('@google/genai');
const path = require('path');
const admin = require('firebase-admin');

const app = express();
const port = process.env.PORT || 3000;

// Firebase Admin 초기화
if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_PRIVATE_KEY && process.env.FIREBASE_CLIENT_EMAIL) {
  try {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.FIREBASE_PROJECT_ID,
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        // 환경변수에서 줄바꿈 문자(\n) 처리
        privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      })
    });
    console.log('[Firebase] Admin SDK 초기화 성공');
  } catch (error) {
    console.error('[Firebase] 초기화 에러:', error);
  }
} else {
  console.log('[Firebase] 환경 변수가 없어 초기화되지 않았습니다. (테스트 환경)');
}

// 미들웨어 설정
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API 클라이언트 초기화
const youtube = google.youtube({
  version: 'v3',
  auth: process.env.YOUTUBE_API_KEY
});

// Gemini 클라이언트 초기화
// 주의: 최신 SDK @google/genai 사용
let ai;
if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== '여기에_제미나이_API_키를_입력하세요') {
  ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}

// 1주일 전 날짜 계산 (YouTube 검색용)
function getOneWeekAgoDate() {
  const date = new Date();
  date.setDate(date.getDate() - 7);
  return date.toISOString();
}

app.get('/api/trends', async (req, res) => {
  try {
    console.log('[API] /api/trends 호출됨');

    if (!process.env.YOUTUBE_API_KEY || process.env.YOUTUBE_API_KEY === '여기에_유튜브_API_키를_입력하세요') {
      return res.status(400).json({ error: 'YouTube API 키가 설정되지 않았습니다.' });
    }

    if (!ai) {
      return res.status(400).json({ error: 'Gemini API 키가 설정되지 않았습니다.' });
    }

    const keywords = ['한국 카페 #shorts', '국내 커피 트렌드 #shorts', '한국 카페 브이로그 #shorts'];
    let allVideos = [];

    // 한글이 포함되어 있는지 확인하는 함수 (외국 영상 강력 필터링)
    const isKorean = (text) => /[가-힣]/.test(text || '');

    console.log('[YouTube API] 데이터 수집 시작...');
    // 각 키워드별로 YouTube 검색
    for (const keyword of keywords) {
      const response = await youtube.search.list({
        part: ['snippet'],
        q: keyword,
        maxResults: 15, // 한글 필터링으로 걸러질 것을 대비해 넉넉하게 수집
        type: ['video'],
        videoDuration: 'short', // 4분 미만 영상 (최대한 shorts 위주로)
        regionCode: 'KR', // 대한민국 기준
        relevanceLanguage: 'ko', // 한국어 중심
        publishedAfter: getOneWeekAgoDate(),
        order: 'viewCount' // 조회수 순 정렬
      });

      if (response.data.items) {
        const videos = response.data.items
          .filter(item => isKorean(item.snippet.title) || isKorean(item.snippet.channelTitle))
          .map(item => ({
            videoId: item.id.videoId,
            title: item.snippet.title,
            description: item.snippet.description,
            channelTitle: item.snippet.channelTitle,
            thumbnail: item.snippet.thumbnails.high.url,
            url: `https://www.youtube.com/watch?v=${item.id.videoId}`
          }));
        allVideos = allVideos.concat(videos);
      }
    }

    // 중복 제거 및 상위 10개 추출
    const uniqueVideosMap = new Map();
    allVideos.forEach(v => uniqueVideosMap.set(v.videoId, v));
    let finalVideos = Array.from(uniqueVideosMap.values()).slice(0, 10);

    console.log(`[YouTube API] 총 ${finalVideos.length}개의 영상 수집 완료. 조회수 확인 중...`);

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
            statsMap.set(item.id, item.statistics.viewCount);
          });

          finalVideos = finalVideos.map(v => {
            const views = parseInt(statsMap.get(v.videoId) || '0', 10);
            let formattedViews = views.toLocaleString() + '회';
            if (views >= 10000) {
              formattedViews = Math.floor(views / 10000) + '만회';
            } else if (views >= 1000) {
              formattedViews = Math.floor(views / 1000) + '천회';
            }
            return { ...v, viewCount: formattedViews, rawViewCount: views };
          });
          
          // 최종적으로 진짜 조회수 높은 순으로 다시 정렬
          finalVideos.sort((a, b) => b.rawViewCount - a.rawViewCount);
        }
      } catch (err) {
        console.error('[오류] 비디오 통계 수집 실패:', err);
      }
    }

    if (finalVideos.length === 0) {
      return res.json({
        summary: '최근 1주일간 수집된 숏폼 영상이 없습니다.',
        marketingIdeas: '데이터가 부족하여 아이디어를 생성할 수 없습니다.',
        videos: []
      });
    }

    // Gemini에 보낼 텍스트 데이터 구성
    const contextText = finalVideos.map((v, i) => `[영상 ${i + 1}] 제목: ${v.title} / 설명: ${v.description}`).join('\n');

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

    console.log('[Gemini API] 트렌드 분석 요청 시작...');
    const aiResponse = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      }
    });

    const aiText = aiResponse.text;
    console.log('[Gemini API] 응답 완료');
    
    // JSON 파싱 시도
    let aiResult;
    try {
      aiResult = JSON.parse(aiText);
    } catch (e) {
      console.error('[오류] Gemini 응답 JSON 파싱 실패:', e);
      return res.status(500).json({ error: 'AI 응답을 처리하는 중 문제가 발생했습니다.', rawText: aiText });
    }

    // Firebase Firestore에 데이터 저장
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
        console.error('[Firebase] 데이터 저장 실패:', dbError);
      }
    }

    // 최종 결과 반환
    res.json({
      summary: aiResult.summary || [],
      marketingIdeas: aiResult.marketingIdeas || [],
      videos: finalVideos
    });

  } catch (error) {
    console.error('[오류] /api/trends 처리 중 예외 발생:', error);
    res.status(500).json({ error: error.message });
  }
});

// 로컬 환경 실행 및 Vercel Serverless Function 지원
if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`[서버 시작] http://localhost:${port} 에서 대시보드가 실행 중입니다.`);
  });
}

module.exports = app;
