import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Defaults from docs/LEADERBOARD.md ("Defaults chosen"); each is one environment setting. */
export const LEADERBOARD_DEFAULTS = {
  LEADERBOARD_SIZE: 50,
  LEADERBOARD_DAILY_XP_CAP: 500,
  LEADERBOARD_INSTRUCTOR_LEARNER_CAP: 100,
  LEADERBOARD_CACHE_SECONDS: 60,
} as const;

type NumberSetting = keyof typeof LEADERBOARD_DEFAULTS;

@Injectable()
export class LeaderboardSettings {
  constructor(@Optional() private readonly config?: ConfigService) {}

  number(name: NumberSetting): number {
    const raw = this.config?.get<string | number>(name);
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return LEADERBOARD_DEFAULTS[name];
    }
    const value = Number(raw);
    return Number.isInteger(value) && value >= 0
      ? value
      : LEADERBOARD_DEFAULTS[name];
  }

  get size(): number {
    return Math.min(200, Math.max(1, this.number('LEADERBOARD_SIZE')));
  }

  get dailyXpCap(): number {
    return this.number('LEADERBOARD_DAILY_XP_CAP');
  }

  get learnerCap(): number {
    return this.number('LEADERBOARD_INSTRUCTOR_LEARNER_CAP');
  }

  get cacheMs(): number {
    return this.number('LEADERBOARD_CACHE_SECONDS') * 1000;
  }

  /** On unless set to false, 0 or no. */
  get requireVerifiedEmail(): boolean {
    const raw = this.config?.get<string | boolean>(
      'LEADERBOARD_REQUIRE_VERIFIED_EMAIL',
    );
    if (raw === undefined || raw === null || String(raw).trim() === '')
      return true;
    return !/^(false|0|no|off)$/i.test(String(raw).trim());
  }
}
