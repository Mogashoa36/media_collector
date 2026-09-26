// The minimum-duration rule, pinned to the exact boundary the product brief
// specifies: 58 seconds is dropped, 59 is kept, and so is 60 and above.
import { describe, it, expect } from 'vitest';
import {
  MIN_DURATION_SECONDS,
  durationOf,
  meetsMinimumDuration,
  filterByDuration,
} from '../src/components/video-vault/js/filters/duration.js';

const nested = (seconds) => ({ id: 'v', video: { duration: seconds } });
const flat = (seconds) => ({ id: 'v', duration: seconds });

describe('minimum duration', () => {
  it('uses the documented threshold', () => {
    expect(MIN_DURATION_SECONDS).toBe(59);
  });

  it('excludes 58 seconds', () => {
    expect(meetsMinimumDuration(nested(58))).toBe(false);
    expect(meetsMinimumDuration(flat(58))).toBe(false);
  });

  it('includes 59 seconds - the boundary is inclusive', () => {
    expect(meetsMinimumDuration(nested(59))).toBe(true);
    expect(meetsMinimumDuration(flat(59))).toBe(true);
  });

  it('includes 60 seconds and beyond', () => {
    for (const seconds of [60, 61, 600, 3600]) {
      expect(meetsMinimumDuration(nested(seconds))).toBe(true);
    }
  });

  it('excludes 57 and below', () => {
    for (const seconds of [0, 1, 30, 57]) {
      expect(meetsMinimumDuration(nested(seconds))).toBe(false);
    }
  });

  it('reads duration from either record shape', () => {
    expect(durationOf(nested(120))).toBe(120);
    expect(durationOf(flat(120))).toBe(120);
    // A nested block wins, matching entity/video.js.
    expect(durationOf({ duration: 10, video: { duration: 20 } })).toBe(20);
  });

  it('treats an unmeasured duration as unknown, not as too short', () => {
    // "We could not measure it" is not the same claim as "it is under a minute",
    // and hiding every record the extractor failed to measure would empty the
    // gallery of exactly the videos most likely to be interesting.
    for (const video of [{}, { video: {} }, { video: { duration: null } }, { duration: undefined }]) {
      expect(durationOf(video)).toBeNull();
      expect(meetsMinimumDuration(video)).toBe(true);
    }
  });

  it('ignores values that are not numbers', () => {
    expect(durationOf({ video: { duration: 'abc' } })).toBeNull();
    expect(durationOf({ video: { duration: NaN } })).toBeNull();
    expect(durationOf({ video: { duration: -5 } })).toBeNull();
  });

  it('honours a custom threshold', () => {
    expect(meetsMinimumDuration(nested(58), 30)).toBe(true);
    expect(meetsMinimumDuration(nested(20), 30)).toBe(false);
  });

  it('filters a list without mutating it', () => {
    const videos = [nested(58), nested(59), nested(60), nested(120)];
    const kept = filterByDuration(videos);

    expect(kept.map((video) => video.video.duration)).toEqual([59, 60, 120]);
    expect(videos).toHaveLength(4);
  });

  it('copes with an empty or missing list', () => {
    expect(filterByDuration([])).toEqual([]);
    expect(filterByDuration(undefined)).toEqual([]);
  });
});
