/**
 * 경기 기록 API 서비스
 *
 * 날짜별 팀 조회 시, 해당 날짜(dateId)에 해당하는 팀만 보여주고,
 * 다른 날짜의 팀이 섞여서 나오는 문제(예: 1월 3일팀을 불러올 때 5월 9일팀까지 같이 나오는 현상)를 방지합니다.
 *
 * 프론트에서 날짜 칸을 누르면, 해당 날짜에 추가된 팀이 어떤 것들인지 바로 확인할 수 있도록
 * 해당 날짜(dateId)에 등록된 팀만 조회하는 API를 제공합니다.
 *
 * 이 파일은 경기 기록/팀/선수 기록 등 관련 API 호출 모듈입니다.
 */

import { apiGet, apiPost, apiPut, apiDelete } from "@/lib/api";
import { TeamRequest, TeamResponse, MatchCreateRequest, MatchUpdateRequest, MatchResponse, DateRecordsResponse, PlayerRecordRequest, PlayerRecordResponse, MatchRecordsResponse } from "@/types/api";

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL || "https://jochukback.onrender.com";

/**
 * 경기 날짜 목록 조회
 */
export async function getMatchDates(): Promise<any[]> {
  try {
    const response = await apiGet<any[]>("/match-dates");
    return response || [];
  } catch (e) {
    console.error("Failed to fetch match dates", e);
    return [];
  }
}

function getDateStringKST(dateInput: string | number): string {
  // dateInput이 yyyy-mm-dd string이면 그대로, 숫자(timestamp)이면 KST로 맞추기
  if (typeof dateInput === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)) {
    return dateInput;
  }
  let timestamp: number;
  if (typeof dateInput === "string" && !isNaN(Number(dateInput))) {
    timestamp = Number(dateInput);
  } else if (typeof dateInput === "number") {
    timestamp = dateInput;
  } else if (typeof dateInput === "string") {
    // ISO string handling
    const parsed = new Date(dateInput).getTime();
    if (!isNaN(parsed)) {
      timestamp = parsed;
    } else {
      throw new Error("[recordsService] Invalid dateId: " + String(dateInput));
    }
  } else {
    throw new Error("[recordsService] Invalid dateId: " + String(dateInput));
  }
  // KST는 UTC+9, 자바스크립트 Date.UTC 기준으로 맞춥니다
  const d = new Date(timestamp);
  // KST 기준 날짜로 변환 (timestamp가 이미 KST면 여기에 +9시간 더하면 안됨)
  // 서버 저장이 UTC 타임스탬프라면 +9시간, 클라에서 밀리초로 전달이면 그대로
  // 일단 시간대를 보정하지 않고 그대로 변환 (문제시 여기 조정)
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export async function getRecordsByDate(dateId: string | number): Promise<DateRecordsResponse & { addedTeams: any[] }> {
  let dateStr: string;
  try {
    dateStr = getDateStringKST(dateId);
  } catch (e) {
    console.error("[recordsService] getRecordsByDate invalid dateId:", dateId, e);
    throw e;
  }

  // 1) 해당 날짜의 경기 결과(MatchResults) 조회
  let matches: any[] = [];
  try {
    // 백엔드의 MatchResultController 패치에 맞춰 /match-results/:dateId 호출
    matches = await apiGet<any[]>(`/match-results/${dateStr}`);
    if (!Array.isArray(matches)) matches = [];
  } catch (e) {
    console.warn(`[recordsService] No match results found for ${dateStr} at /match-results/${dateStr}`);
    matches = [];
  }

  // 만약 특정 날짜 조회가 비어있다면 전체에서 필터링 (폴백)
  if (matches.length === 0) {
    try {
      const allResults = await apiGet<any[]>(`/match-results`);
      matches = (allResults || []).filter((m) => m && m.dateId === dateStr);
    } catch (e) {
      matches = [];
    }
  }

  // 2) 해당 날짜의 선수 출석 기록만!
  let playerRecords: any[] = [];
  try {
    playerRecords = await apiGet<any[]>(`/player-records`, { dateId: dateStr });
    playerRecords = (playerRecords || []).filter((rec) => {
      if (!rec) return false;
      if (rec.dateId === dateStr) return true;
      if (typeof rec.dateId === "number") {
        try {
          const recDateStr = getDateStringKST(rec.dateId);
          if (recDateStr === dateStr) return true;
        } catch (_) { }
      }
      // team의 dateId까지 검사
      if (rec.team && rec.team.dateId) {
        try {
          const teamDateStr = getDateStringKST(rec.team.dateId);
          if (teamDateStr === dateStr) return true;
        } catch (_) { }
      }
      return false;
    });
  } catch (err) {
    playerRecords = [];
  }

  // 3) 해당 날짜(dateId)에 생성된 팀 모두 조회
  let teamsRaw: any[] = [];
  try {
    teamsRaw = await apiGet<any[]>(`/teams`);
    if (!Array.isArray(teamsRaw)) teamsRaw = [];
  } catch (err) {
    teamsRaw = [];
  }

  // 날짜에 추가(등록)된 팀 구하기
  const addedTeams = (teamsRaw || []).filter((team) => {
    if (!team) return false;
    // 1. team.dateId: "yyyy-mm-dd" string
    if (typeof team.dateId === "string" && team.dateId === dateStr) return true;
    // 2. team.dateId: number 형식 timestamp
    if (team.dateId && typeof team.dateId !== "string" && !isNaN(Number(team.dateId))) {
      try {
        const dStr = getDateStringKST(team.dateId);
        if (dStr === dateStr) return true;
      } catch (_) { }
    }
    // 3. team.createdAt, team.created_at
    for (const createdField of ["createdAt", "created_at"]) {
      if (team[createdField]) {
        if (typeof team[createdField] === "string") {
          if (team[createdField].startsWith(dateStr)) return true;
          try {
            const created = new Date(team[createdField]);
            if (!isNaN(created.getTime())) {
              const pad = (n: number) => n.toString().padStart(2, "0");
              const createdStr = `${created.getFullYear()}-${pad(created.getMonth() + 1)}-${pad(created.getDate())}`;
              if (createdStr === dateStr) return true;
            }
          } catch (_) { }
        }
      }
    }
    // 4. team.matchDate
    if (team.matchDate && team.matchDate === dateStr) return true;

    // 5. [NEW] team.dateId (Direct ID Match) - 가장 정확함
    if (team.dateId) {
      // team.dateId가 숫자형(timestamp)일 수도 있고, 문자형일 수도 있음
      // 입력 dateId(함수 인자)와 비교
      if (String(team.dateId) === String(dateId)) return true;
      // 날짜 스트링으로 변환해서 비교
      try {
        const teamDateStr = getDateStringKST(team.dateId);
        if (teamDateStr === dateStr) return true;
      } catch (_) { }
    }

    return false;
  });

  const teamsForThisDate = addedTeams;

  // 팀/출석/매치팀Id 기반으로 key 세트 구성
  const playerRecordTeamIds = new Set(playerRecords.map((rec) => Number(rec.teamId ?? rec.team?.id)).filter((tid) => typeof tid === "number" && !isNaN(tid)));
  const matchTeamIds = new Set(matches.map((m) => Number(m.teamId ?? m.team_id)).filter((tid) => typeof tid === "number" && !isNaN(tid)));
  const rawDateTeamIds = new Set(teamsForThisDate.map((team) => Number(team.id)).filter((tid) => typeof tid === "number" && !isNaN(tid)));
  const validTeamIds = new Set([...playerRecordTeamIds, ...matchTeamIds, ...rawDateTeamIds]);
  const teamsMap: Record<string, any> = {};

  // 출석 기반 팀 맵 세팅
  for (const rec of playerRecords) {
    const teamId = rec.team?.id ?? rec.teamId;
    if (!teamId || !validTeamIds.has(Number(teamId))) continue;
    if (rec.team?.dateId) {
      try {
        const recTeamDateStr = getDateStringKST(rec.team.dateId);
        if (recTeamDateStr !== dateStr) continue;
      } catch (_) {
        continue;
      }
    }
    const key = String(teamId);
    if (!teamsMap[key]) {
      teamsMap[key] = {
        id: rec.team?.id ?? teamId,
        teamName: rec.team?.teamName ?? `팀_${teamId ?? "unknown"}`,
        dateId: dateStr,
        players: [],
      };
    }
    if (rec.player) {
      let recDateStr: string | null = null;
      if (typeof rec.dateId === "string") {
        if (/^\d{4}-\d{2}-\d{2}$/.test(rec.dateId)) {
          recDateStr = rec.dateId;
        } else {
          try {
            recDateStr = getDateStringKST(rec.dateId);
          } catch (_) {
            recDateStr = null;
          }
        }
      } else if (typeof rec.dateId === "number" && !isNaN(rec.dateId)) {
        try {
          recDateStr = getDateStringKST(rec.dateId);
        } catch (_) {
          recDateStr = null;
        }
      }
      if (recDateStr === dateStr || !rec.dateId) {
        teamsMap[key].players.push(rec.player);
      }
    }
  }

  // 매치에서만 있고 출석기록엔 없는 팀 추가
  for (const m of matches) {
    const tId = m.teamId ?? m.team_id;
    if ((typeof tId === "number" || typeof tId === "string") && !isNaN(Number(tId)) && validTeamIds.has(Number(tId)) && !teamsMap[String(tId)]) {
      if (m.matchDate && m.matchDate !== dateStr) continue;
      teamsMap[String(tId)] = {
        id: tId,
        teamName: m.teamName ?? m.team_name ?? `팀_${tId}`,
        dateId: dateStr,
        players: [],
      };
    }
  }

  // 해당 날짜에 생성된 팀인데 출석/매치 기록에 전혀 없는 팀도 추가
  // 해당 날짜에 생성된 팀인데 출석/매치 기록에 전혀 없는 팀도 추가
  for (const team of teamsForThisDate) {
    const tId = team.id;
    // ghost team 방지: teamName이 없으면 skip
    if (!tId || !validTeamIds.has(Number(tId)) || !team.teamName) continue;

    const key = String(tId);
    if (!teamsMap[key]) {
      teamsMap[key] = {
        id: tId,
        teamName: team.teamName ?? team.name ?? `팀_${tId}`,
        dateId: dateStr,
        players: team.players || [],
      };
    } else {
      // 이미 팀이 존재한다면, players 목록이 비어있을 수 있으므로 merge (중복제거)
      if (team.players && team.players.length > 0) {
        const currentPids = new Set(teamsMap[key].players.map((p: any) => p.id));
        for (const p of team.players) {
          if (!currentPids.has(p.id)) {
            teamsMap[key].players.push(p);
            currentPids.add(p.id);
          }
        }
      }
    }
  }


  const teams = Object.values(teamsMap);

  return {
    teams,
    matches,
    addedTeams, // 해당 날짜에 추가된 팀 목록을 별도로 제공
  };
}

/**
 * 모든 경기 기록 목록 조회
 * 엔드포인트: GET /match-records
 */
export async function getAllMatchRecords(): Promise<MatchRecordsResponse[]> {
  console.log("[recordsService] Fetching all match records:", {
    endpoint: `/match-records`,
  });

  try {
    const response = await apiGet<MatchRecordsResponse[]>(`/match-records`);
    console.log("[recordsService] All match records fetched successfully:", response);
    return response;
  } catch (error) {
    console.error("[recordsService] Failed to fetch all match records:", {
      endpoint: `/match-records`,
      error,
    });
    // 에러 발생 시 빈 배열 반환
    return [];
  }
}

/**
 * 팀 생성
 * 엔드포인트: POST /teams
 * DTO: { teamName: string }
 * dateId 등 추가정보 필요하면 options 인자에도 전달
 */
export async function createTeamOnly(name: string, options: Partial<{ dateId: string | number }> = {}): Promise<{ id: number }> {
  console.log("[recordsService] Creating team:", {
    endpoint: `/teams`,
    name,
    options,
  });

  try {
    const payload: any = {
      teamName: name,
    };
    if ("dateId" in options && options.dateId !== undefined) {
      payload.dateId = getDateStringKST(options.dateId);
    }
    const response = await apiPost<{ id: number }>(`/teams`, payload);
    console.log("[recordsService] Team created successfully:", response);
    return response;
  } catch (error) {
    console.error("[recordsService] Failed to create team:", {
      endpoint: `/teams`,
      name,
      options,
      error,
    });
    throw error;
  }
}

/**
 * 팀에 선수 추가 (개별 선수 등록)
 * 엔드포인트: POST /team-players
 * DTO: { teamId: number, playerId: number, joinedAt: string (ISO 8601) }
 */
export async function addPlayerToTeam(teamId: number, playerId: number, joinedAt: string): Promise<void> {
  console.log("[recordsService] Adding player to team:", {
    endpoint: `/team-players`,
    teamId,
    playerId,
    joinedAt,
  });

  try {
    await apiPost<void>(`/team-players`, {
      teamId,
      playerId,
      joinedAt,
    });
    console.log("[recordsService] Player added successfully:", {
      teamId,
      playerId,
    });
  } catch (error) {
    console.error("[recordsService] Failed to add player to team:", {
      endpoint: `/team-players`,
      teamId,
      playerId,
      joinedAt,
      error,
    });
    throw error;
  }
}

/**
 * 팀 추가 (레거시 - 호환성 유지)
 * 엔드포인트: POST /team-players
 * @deprecated 이 함수는 더 이상 사용되지 않습니다. addPlayerToTeam을 사용하세요.
 */
export async function createTeam(data: TeamRequest): Promise<TeamResponse> {
  console.log("[recordsService] Creating team:", {
    endpoint: `/team-players`,
    data,
    dataStringified: JSON.stringify(data),
  });

  try {
    const response = await apiPost<TeamResponse>(`/team-players`, data);
    console.log("[recordsService] Team created successfully:", response);
    return response;
  } catch (error) {
    console.error("[recordsService] Failed to create team:", {
      endpoint: `/team-players`,
      data,
      error,
    });
    throw error;
  }
}

/**
 * 팀 수정
 */
export async function updateTeam(teamId: string, data: Partial<TeamRequest>): Promise<TeamResponse> {
  return apiPut<TeamResponse>(`/teams/${teamId}`, data);
}

/**
 * 팀 삭제
 */
export async function deleteTeam(teamId: string): Promise<void> {
  return apiDelete<void>(`/teams/${teamId}`);
}

/**
 * 경기 결과 추가
 */
export async function createMatch(data: MatchCreateRequest): Promise<MatchResponse> {
  // dateId가 YYYY-MM-DD 형식인지 확인
  const payload = {
    ...data,
    dateId: getDateStringKST(data.dateId),
  };
  return apiPost<MatchResponse>(`/match-results`, payload);
}

/**
 * 경기 결과 수정
 */
export async function updateMatch(matchId: string, data: Partial<MatchUpdateRequest>): Promise<MatchResponse> {
  // dateId가 포함된 경우 YYYY-MM-DD 형식으로 변환
  const payload = { ...data };
  if (data.dateId) {
    payload.dateId = getDateStringKST(data.dateId);
  }
  return apiPut<MatchResponse>(`/match-results/${matchId}`, payload);
}

/**
 * 경기 결과 삭제
 */
export async function deleteMatch(matchId: string): Promise<void> {
  return apiDelete<void>(`/match-results/${matchId}`);
}

/**
 * 선수 경기 기록 추가/수정
 * 엔드포인트: POST /player-records
 * 백엔드 DTO: CreatePlayerRecordDto
 *
 * 출석 상태는 boolean 하나로만 관리:
 * - true: 참석 (체크됨)
 * - false: 불참 (체크 안됨)
 */
export async function savePlayerRecord(data: PlayerRecordRequest): Promise<void> {
  const payload: PlayerRecordRequest = {
    ...data,
    // dateId를 항상 YYYY-MM-DD 문자열로 변환하여 전송 (서버-클라 시간대 불일치 방지)
    dateId: getDateStringKST(data.dateId),
  };

  console.log("[recordsService] Saving player record:", {
    endpoint: "/player-records",
    payload,
  });

  try {
    await apiPost<void>("/player-records", payload);
    console.log("[recordsService] Player record saved successfully:", payload);
  } catch (error) {
    console.error("[recordsService] Failed to save player record:", {
      endpoint: "/player-records",
      payload,
      error,
    });
    throw error;
  }
}

/**
 * 팀의 선수 경기 기록 조회
 * 엔드포인트: GET /player-records?dateId={dateId}
 *
 * dateId (밀리초|날짜string)으로 반드시 날짜별로만 조회!
 */
export async function getPlayerRecords(dateId: string | number): Promise<PlayerRecordResponse[]> {
  try {
    // API 호출 전 날짜 포맷팅 (YYYY-MM-DD)
    const dateStr = getDateStringKST(dateId);

    // 쿼리 파라미터 대신 경로 파라미터 사용 (/player-records/YYYY-MM-DD)
    const response = await apiGet<PlayerRecordResponse[]>(`/player-records/${dateStr}`);

    // 응답 필터링 (이미 서버에서 필터링해서 주겠지만 이중 체크)
    return (response || []).filter((rec) => {
      if (!rec || rec.dateId === undefined || rec.dateId === null) return false;

      // 날짜 스트링/값 비교 (YYYY-MM-DD)
      const recDateId = String(rec.dateId);

      if (recDateId.includes(dateStr)) return true;

      // 타임스탬프 비교
      if (typeof rec.dateId === "number") {
        try {
          return getDateStringKST(rec.dateId) === dateStr;
        } catch (_) { return false; }
      }

      return recDateId.startsWith(dateStr);
    });
  } catch (error) {
    console.error("[recordsService] getPlayerRecords error:", {
      endpoint: "/player-records",
      dateId,
      error,
    });
    return [];
  }
}
