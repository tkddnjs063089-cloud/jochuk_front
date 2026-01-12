/**
 * API 요청/응답 타입 정의
 */

import { TeamInfo } from "./records";

/**
 * API 응답 래퍼
 */
export interface ApiResponse<T> {
  data: T;
  message?: string;
  success?: boolean;
}

/* ============================
   팀 관련
============================ */

export interface TeamRequest {
  dateId: string;
  teamName: string;
  players: { name: string; position: string }[];
}

export interface TeamResponse extends TeamInfo {
  id: number; // ✅ number로 고정
  dateId: string;
  createdAt?: string;
  updatedAt?: string;
}

/* ============================
   경기 관련
============================ */

/** 경기 생성 요청 (MatchResults 전용) */
export interface MatchCreateRequest {
  dateId: string;
  team1Name: string;
  team2Name: string;
  team1Score: number;
  team2Score: number;
}

/** 경기 수정 요청 (MatchResults 전용) */
export interface MatchUpdateRequest {
  dateId: string;
  team1Name: string;
  team2Name: string;
  team1Score: number;
  team2Score: number;
}

/** 경기 응답 (MatchResults 전용) */
export interface MatchResponse {
  id: string | number;
  dateId: string;

  team1Name: string;
  team1Score: number;
  team1Result: "WIN" | "LOSE" | "DRAW";

  team2Name: string;
  team2Score: number;
  team2Result: "WIN" | "LOSE" | "DRAW";

  createdAt?: string;
  updatedAt?: string;
}

/** 날짜별 기록 */
export interface DateRecordsResponse {
  teams: TeamResponse[];
  matches: MatchResponse[];
}

/** 모든 경기 기록 목록 응답 */
export interface MatchRecordsResponse {
  dateId: number;
  date: string; // ISO 8601 형식
  teams?: TeamResponse[];
  matches?: MatchResponse[];
}

/* ============================
   선수 관련
============================ */

export interface PlayerResponse {
  id: number;
  name: string;
  createdAt: string;
}

export type Player = PlayerResponse;

/* ============================
   선수 경기 기록
============================ */

export interface PlayerRecordRequest {
  playerId: number;
  teamId: number;
  dateId: string | number;
  attendance: boolean;
  goals?: number;
  assists?: number;
  cleanSheet?: number;
  mom?: number;
  wins?: number;
  draws?: number;
  losses?: number;
  late?: boolean;
}

export type PlayerRecordResponse = {
  playerId: number;
  teamId: number;
  dateId: string | number;
  attendance: boolean;
  goals?: number;
  assists?: number;
  cleanSheet?: number;
  mom?: number;
  wins?: number;
  draws?: number;
  losses?: number;
};
