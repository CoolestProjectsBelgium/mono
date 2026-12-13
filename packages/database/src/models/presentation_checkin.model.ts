import { Column, Model, Table, DataType, ForeignKey, BelongsTo, Index } from 'sequelize-typescript';
import { InferAttributes, InferCreationAttributes } from 'sequelize';
import { Account } from './account.model';

/**
 * One row per (presentation Account, source IP, device name), upserted on
 * every heartbeat call from a Pi's `sync-deck.sh`. The fleet commonly shares
 * a single Account, and at a venue every Pi usually reaches the API through
 * the same NAT (one public IP), so the device name (the Pi's hostname, sent
 * by `sync-deck.sh`) is what tells them apart. Pis with an older script send
 * no name and get `''`: one row per IP, as before. `lastSeenAt` lets staff
 * tell which Pis have gone quiet.
 *
 * The unique index replaced `presentation-checkin-account-ip-unique`
 * (accountId, ipAddress); `build_tools/db-migrations/2026-12-13-presentation-checkin-device-name.cjs`
 * swaps it on existing databases, which `sync({ alter: true })` cannot.
 */
@Table
export class PresentationCheckin extends Model<
  InferAttributes<PresentationCheckin>,
  InferCreationAttributes<PresentationCheckin>
> {
  @ForeignKey(() => Account)
  @Index({ name: 'presentation-checkin-device-unique', unique: true })
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare accountId: number;

  @BelongsTo(() => Account)
  declare account?: Account;

  @Index({ name: 'presentation-checkin-device-unique', unique: true })
  @Column({ type: DataType.STRING(45), allowNull: false })
  declare ipAddress: string;

  /** The Pi's hostname; `''` when its sync script is too old to send one. */
  @Index({ name: 'presentation-checkin-device-unique', unique: true })
  @Column({ type: DataType.STRING(63), allowNull: false, defaultValue: '' })
  declare deviceName: string;

  @Column({ type: DataType.DATE, allowNull: false })
  declare lastSeenAt: Date;
}
