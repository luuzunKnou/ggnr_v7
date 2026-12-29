/**
 * 악취 민원 (odor_linkage 스키마). 설계안 2.9
 * 지연 여부는 due_at 경과 + 미완료로 조회 시 계산한다. 첨부는 file_data(세그먼트 comp).
 */
import { index, integer, pgSchema, serial, text, timestamp, varchar } from 'drizzle-orm/pg-core';
import { geomPoint5181, odorSensor } from './odor_sensor';

const odorLinkage = pgSchema('odor_linkage');

export const odorComplaint = odorLinkage.table(
  'odor_complaint',
  {
    complaintKey: serial('complaint_key').primaryKey().notNull(),
    complaintNo: varchar('complaint_no'),
    receivedAt: timestamp('received_at', { withTimezone: true, mode: 'string' }).notNull(),
    complaintType: varchar('complaint_type'),
    title: varchar('title').notNull(),
    content: text('content'),
    complainantNm: varchar('complainant_nm'),
    phone: varchar('phone'),
    sensorKey: integer('sensor_key').references(() => odorSensor.sensorKey, { onDelete: 'set null' }),
    emdNm: varchar('emd_nm'),
    locationNote: varchar('location_note'),
    geom: geomPoint5181('geom'),
    dueAt: timestamp('due_at', { withTimezone: true, mode: 'string' }),
    status: varchar('status').notNull().default('접수'),
    createdBy: varchar('created_by'),
  },
  (t) => [index('odor_complaint_received_idx').on(t.receivedAt.desc())]
);

export type OdorComplaint = typeof odorComplaint.$inferSelect;

export const odorComplaintTableComment = '악취 민원';
export const odorComplaintColumnComments: Record<string, string> = {
  complaint_key: '민원 키',
  complaint_no: '민원 번호',
  received_at: '접수일',
  complaint_type: '민원 유형',
  title: '제목',
  content: '내용',
  complainant_nm: '민원인',
  phone: '연락처',
  sensor_key: '연관 지점',
  emd_nm: '행정동',
  location_note: '위치 메모',
  geom: '위치 (EPSG:5181)',
  due_at: '처리기한',
  status: '처리 상태 (접수/처리중/완료)',
  created_by: '등록자',
};
