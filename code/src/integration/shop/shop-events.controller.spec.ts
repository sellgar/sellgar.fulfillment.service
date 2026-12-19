import { BadRequestException } from '@nestjs/common';
import { RmqContext } from '@nestjs/microservices';

import { ShopEventsController } from './shop-events.controller';
import { ShopProjectionRepository } from './shop-projection.repository';

describe('Shop event delivery', () => {
  const projections = { apply: jest.fn() };
  const channel = { ack: jest.fn(), nack: jest.fn() };
  const message = {};
  const context = {
    getChannelRef: () => channel,
    getMessage: () => message,
  } as unknown as RmqContext;
  const controller = new ShopEventsController(projections as unknown as ShopProjectionRepository);

  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('acknowledges a durably parked gap without depending on the Shop source', async () => {
    projections.apply.mockResolvedValue({ uuid: 'shop', status: 'parked' });

    await controller.apply({}, context);

    expect(channel.ack).toHaveBeenCalledWith(message);
    expect(channel.nack).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('retains a failed write until the retry delay has elapsed', async () => {
    projections.apply.mockRejectedValue(new Error('Database unavailable'));
    const delivery = controller.apply({}, context);

    await jest.advanceTimersByTimeAsync(999);
    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).not.toHaveBeenCalled();

    await jest.advanceTimersByTimeAsync(1);
    await delivery;
    expect(channel.nack).toHaveBeenCalledWith(message, false, true);
  });

  it('dead-letters invalid data without retrying it', async () => {
    projections.apply.mockRejectedValue(new BadRequestException());

    await controller.apply({}, context);

    expect(channel.ack).not.toHaveBeenCalled();
    expect(channel.nack).toHaveBeenCalledWith(message, false, false);
    expect(jest.getTimerCount()).toBe(0);
  });
});
