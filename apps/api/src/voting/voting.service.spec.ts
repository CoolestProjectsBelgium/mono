import type { Mock } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/sequelize';
import {
  Account,
  Award,
  Event,
  EventTable,
  Project,
  Vote,
  VoteCategory,
} from '@coolestprojects/database';
import { Sequelize } from 'sequelize-typescript';
import { VotingService } from './voting.service';

describe('VotingService', () => {
  let service: VotingService;
  let eventFindOne: Mock;
  let eventFindByPk: Mock;
  let query: Mock;
  let voteDestroy: Mock;
  let awardDestroy: Mock;

  beforeEach(async () => {
    eventFindOne = vi.fn();
    eventFindByPk = vi.fn();
    query = vi.fn().mockResolvedValue([]);
    voteDestroy = vi.fn().mockResolvedValue(2);
    awardDestroy = vi.fn().mockResolvedValue(1);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        VotingService,
        {
          provide: Sequelize,
          useValue: { query },
        },
        {
          provide: getModelToken(Event),
          useValue: { findOne: eventFindOne, findByPk: eventFindByPk },
        },
        { provide: getModelToken(Vote), useValue: { destroy: voteDestroy } },
        { provide: getModelToken(Project), useValue: {} },
        { provide: getModelToken(VoteCategory), useValue: {} },
        { provide: getModelToken(EventTable), useValue: {} },
        { provide: getModelToken(Award), useValue: { destroy: awardDestroy } },
      ],
    }).compile();

    service = module.get<VotingService>(VotingService);
  });

  describe('getAccount', () => {
    it('includes voting window dates from the active event', async () => {
      const votingStartDate = new Date('2026-09-01T10:00:00.000Z');
      const votingEndDate = new Date('2026-09-03T18:00:00.000Z');

      vi.spyOn(Account, 'findByPk').mockResolvedValue({
        id: 3,
        email: 'jury',
      });

      eventFindOne.mockResolvedValue({
        id: 1,
        votingStartDate,
        votingEndDate,
      });

      const result = await service.getAccount(3);

      expect(result).toEqual({
        id: 3,
        email: 'jury',
        eventId: 1,
        votingStartDate: votingStartDate.toISOString(),
        votingEndDate: votingEndDate.toISOString(),
      });
    });
  });

  describe('voting controls', () => {
    it('rejects non-positive voting durations', async () => {
      eventFindByPk.mockResolvedValue({ votingOpen: false });

      await expect(service.openVotingWithDuration(1, 0)).rejects.toThrow(
        'Voting duration must be greater than zero',
      );
    });

    it('clears previous votes and awards only when requested', async () => {
      const event: any = { votingOpen: false, save: vi.fn() };
      eventFindByPk.mockResolvedValue(event);

      await service.openVotingWithDuration(1, 30, false);
      expect(voteDestroy).not.toHaveBeenCalled();
      expect(awardDestroy).not.toHaveBeenCalled();

      await service.openVotingWithDuration(1, 30, true);
      expect(voteDestroy).toHaveBeenCalledWith({ where: { eventId: 1 } });
      expect(awardDestroy).toHaveBeenCalledWith({ where: { eventId: 1 } });
    });

    it('publishes a timer event when voting starts', async () => {
      const event: {
        votingOpen: boolean;
        save: ReturnType<typeof vi.fn>;
        votingStartDate?: Date;
        votingEndDate?: Date;
      } = {
        votingOpen: false,
        save: vi.fn(),
      };
      eventFindByPk.mockResolvedValue(event);

      const events: unknown[] = [];
      service.stream().subscribe((value) => events.push(value));
      await service.openVotingWithDuration(1, 30);

      expect(event.save).toHaveBeenCalled();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ type: 'timer' });
      expect(event.votingEndDate!.getTime()).toBeGreaterThan(
        event.votingStartDate!.getTime(),
      );
    });

    it('extends an open voting window and publishes the new end date', async () => {
      const votingEndDate = new Date(Date.now() + 10 * 60 * 1000);
      const event = {
        votingOpen: true,
        votingStartDate: new Date(Date.now() - 50 * 60 * 1000),
        votingEndDate,
        save: vi.fn(),
      };
      eventFindByPk.mockResolvedValue(event);

      const events: unknown[] = [];
      service.stream().subscribe((value) => events.push(value));
      await service.extendVoting(1, 15);

      expect(event.votingEndDate.getTime()).toBe(
        votingEndDate.getTime() + 15 * 60 * 1000,
      );
      expect(event.save).toHaveBeenCalled();
      expect(events).toEqual([
        expect.objectContaining({
          type: 'timer',
          startDate: event.votingStartDate,
          endDate: event.votingEndDate,
        }),
      ]);
    });

    it('refuses to extend a closed voting window', async () => {
      const event = { votingOpen: false, save: vi.fn() };
      eventFindByPk.mockResolvedValue(event);

      await expect(service.extendVoting(1, 10)).rejects.toThrow(
        'Voting is not open',
      );
      expect(event.save).not.toHaveBeenCalled();
    });

    it.each([0, -5, 2.5, Number.NaN, 241])(
      'rejects %s minutes before touching the event',
      async (minutes) => {
        await expect(service.extendVoting(1, minutes)).rejects.toThrow(
          'Minutes to add must be a whole number',
        );
        expect(eventFindByPk).not.toHaveBeenCalled();
      },
    );

    it('allows stopping an already closed voting window', async () => {
      const event = {
        votingOpen: false,
        votingStartDate: new Date('2026-09-01T10:00:00.000Z'),
        votingEndDate: new Date('2026-09-01T11:00:00.000Z'),
        save: vi.fn(),
      };
      eventFindByPk.mockResolvedValue(event);

      await expect(service.closeVotingNow(1)).resolves.toBeUndefined();
      expect(event.save).not.toHaveBeenCalled();
    });

    it('scopes calculated votes to the requested event', async () => {
      eventFindByPk.mockResolvedValue({ votingOpen: false });

      await service.calculateVotes(42);

      expect(query).toHaveBeenCalledWith(
        expect.stringContaining('WHERE v.eventId = :eventId'),
        {
          type: expect.anything(),
          replacements: { eventId: 42 },
        },
      );
    });
  });
});
