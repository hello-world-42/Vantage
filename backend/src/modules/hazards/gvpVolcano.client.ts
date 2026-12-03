import { SaxesParser } from 'saxes';
import type { VolcanoData, VolcanoReport } from '@vantage/shared/modules/hazardActivity';
import { createSingleflight } from '../../lib/singleflight.js';
import { checkPoint, fetchHazardText, HazardProviderError, hazardDistanceKm, type HazardClientOptions } from './hazardActivity.service.js';

const REPORT_URL = 'https://volcano.si.edu/reports_weekly.cfm';
const FEED_URL = new URL('https://volcano.si.edu/news/WeeklyVolcanoRSS.xml');
const GEORSS = 'http://www.georss.org/georss';
const FEED_TTL_MS = 3_600_000;
const STALE_AFTER_MS = 10 * 86_400_000;
const ITEM_FIELDS = new Set(['title', 'description', 'guid', 'pubDate', 'point']);

interface WeeklyFeed {
  issuedAt: string;
  reports: Omit<VolcanoReport, 'distanceKm'>[];
}

function isoDate(date: string | undefined): string {
  const timestamp = Date.parse(date ?? '');
  if (!Number.isFinite(timestamp)) throw new Error('Invalid Smithsonian report date.');
  return new Date(timestamp).toISOString();
}

function parseReport(fields: Record<string, string>): Omit<VolcanoReport, 'distanceKm'> {
  const title = /^(.*?) \(([^()]*)\) - Report for (.+?) - (.+)$/.exec(fields.title ?? '');
  const point = fields.point?.trim().split(/\s+/);
  const link = /^https:\/\/volcano\.si\.edu\/reports_weekly\.cfm#vn_(\d{6})$/.exec(fields.guid ?? '');
  if (!title || !point || point.length !== 2 || !link ||
    !point.every((coordinate) => /^-?\d+(?:\.\d+)?$/.test(coordinate))) {
    throw new Error('Invalid Smithsonian weekly report.');
  }

  const [lat, lng] = point.map(Number);
  checkPoint(lat, lng, 1, 1);
  return {
    id: link[1], name: title[1], country: title[2], lat, lng,
    issuedAt: isoDate(fields.pubDate), reportPeriod: title[3], activity: title[4],
    description: (fields.description ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(),
    url: `${REPORT_URL}#vn_${link[1]}`,
  };
}

export function parseVolcanoFeed(xml: string): WeeklyFeed {
  const parser = new SaxesParser({ xmlns: true });
  const path: string[] = [];
  const reports: WeeklyFeed['reports'] = [];
  let issuedAt: string | undefined;
  let item: Record<string, string> | undefined;
  let field: { name: string; depth: number; text: string } | undefined;
  parser.on('doctype', () => { throw new Error('Unexpected document type in Smithsonian feed.'); });
  parser.on('opentag', (tag) => {
    path.push(tag.local);
    if (path[0] !== 'rss') throw new Error('Invalid Smithsonian RSS root.');
    if (path[1] !== 'channel') return;
    if (path.length === 3 && tag.local === 'item') item = {};
    if (path.length === 3 && tag.local === 'pubDate') field = { name: 'pubDate', depth: 3, text: '' };
    if (path.length === 4 && item && ITEM_FIELDS.has(tag.local) &&
        (tag.local === 'point' ? tag.uri === GEORSS : tag.uri === '')) {
      field = { name: tag.local, depth: 4, text: '' };
    }
  });
  function capture(text: string) {
    if (field) field.text += text;
  }
  parser.on('text', capture);
  parser.on('cdata', capture);
  parser.on('closetag', () => {
    if (field?.depth === path.length) {
      if (item) item[field.name] = field.text.trim();
      else issuedAt = field.text.trim();
      field = undefined;
    }
    if (path.length === 3 && item && path[2] === 'item') {
      reports.push(parseReport(item));
      item = undefined;
    }
    path.pop();
  });
  parser.write(xml).close();
  return { issuedAt: isoDate(issuedAt), reports };
}

export function createVolcanoClient() {
  const flight = createSingleflight();
  let cached: { feed: WeeklyFeed; retrievedAt: number } | undefined;
  let retryAt = 0;

  async function globalFeed(options: HazardClientOptions) {
    const now = options.now ?? Date.now;
    if (cached && cached.retrievedAt + FEED_TTL_MS > now()) return cached;
    if (retryAt > now()) throw new Error('Smithsonian weekly feed is temporarily unavailable.');
    return flight.run('weekly-volcano-feed', async () => {
      try {
        const xml = await fetchHazardText(FEED_URL, options, 'application/rss+xml, text/xml');
        const entry = { feed: parseVolcanoFeed(xml), retrievedAt: now() };
        cached = entry;
        return entry;
      } catch (error) {
        retryAt = now() + (error instanceof HazardProviderError ? error.retryAfterMs : 60_000);
        throw new Error('Smithsonian weekly feed could not be loaded.');
      }
    });
  }

  return async function fetchVolcanoes(lat: number, lng: number, options: HazardClientOptions = {}) {
    const radiusKm = options.radiusKm ?? 300;
    checkPoint(lat, lng, radiusKm, 1000);
    const { feed, retrievedAt } = await globalFeed(options);
    const reports = feed.reports
      .map((report) => ({ ...report, distanceKm: hazardDistanceKm(lat, lng, report.lat, report.lng) }))
      .filter((report) => report.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .map((report) => ({ ...report, distanceKm: Math.round(report.distanceKm * 10) / 10 }));
    const data: VolcanoData = {
      kind: 'volcanoes', query: { lat, lng, radiusKm }, reports,
      feedIssuedAt: feed.issuedAt, feedRetrievedAt: new Date(retrievedAt).toISOString(),
      stale: (options.now ?? Date.now)() - Date.parse(feed.issuedAt) > STALE_AFTER_MS,
      coverage: 'The weekly report covers selected activity worldwide. Local monitoring agencies publish current alerts.',
      attribution: { text: 'Smithsonian / USGS Weekly Volcanic Activity Report', url: REPORT_URL },
    };
    return { status: 'ok' as const, source: 'Smithsonian GVP / USGS', data };
  };
}
