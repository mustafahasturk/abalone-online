'use strict';

module.exports = {
  DefaultPort: 3000,
  AbandonGraceMs: 15000,
  RoomIdleTimeoutMs: 30 * 60 * 1000,
  FinishedRoomTimeoutMs: 5 * 60 * 1000,
  RoomPruneIntervalMs: 5 * 60 * 1000,
  TickIntervalMs: 1000,
  ValidTimeControls: [0, 180, 300, 600],
  ValidLayouts: ['classic', 'belgian_daisy', 'german_daisy'],
  MaxRooms: 500,
  MaxSpectatorsPerRoom: 20,
  MaxSnapshotsPerRoom: 220,
  MaxChatHistory: 50,
  MaxRoomImagesInHistory: 8,
  MaxChatImageLength: 150000,
  MaxOfflineInboxUsers: 2000,
  MaxOfflineMessages: 30,
  MaxOfflineImagesPerUser: 4,
  MaxOfflineRequests: 20,
  MaxGroups: 1000,
  MaxGroupMembers: 3,
  MaxOfflineGroupEvents: 20,
  OfflineInboxTtlMs: 24 * 60 * 60 * 1000,
  SocketMaxBufferSize: 256 * 1024,
  RoomCodeAlphabet: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
};
