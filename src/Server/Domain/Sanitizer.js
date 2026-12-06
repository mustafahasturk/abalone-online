'use strict';

const Constants = require('./Constants');

const TagAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function ComputeUserTag(UserId) {
  const Text = String(UserId || '');
  let Hash = 2166136261;
  for (let Index = 0; Index < Text.length; Index++) {
    Hash ^= Text.charCodeAt(Index);
    Hash = Math.imul(Hash, 16777619) >>> 0;
  }
  let Tag = '';
  for (let Step = 0; Step < 4; Step++) {
    Tag += TagAlphabet[Hash % TagAlphabet.length];
    Hash = Math.floor(Hash / TagAlphabet.length);
    if (Hash === 0) Hash = 982451653 + Step;
  }
  return Tag;
}

function SanitizeName(Name) {
  if (typeof Name !== 'string') return 'Player';
  const Clean = Name.trim().replace(/[<>]/g, '').slice(0, 18);
  return Clean || 'Player';
}

const PresetAvatarPattern = /^preset:[0-7]$/;
const ImageDataUrlPattern = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const AudioDataUrlPattern = /^data:audio\/(webm|ogg|mp4|mpeg|aac|wav)(?:;[a-z0-9=.-]+)*;base64,[A-Za-z0-9+/=]+$/i;

function SanitizeAvatar(Avatar) {
  if (typeof Avatar !== 'string') return 'preset:0';
  const Trimmed = Avatar.trim();
  if (PresetAvatarPattern.test(Trimmed)) return Trimmed;
  if (Trimmed.length <= 30000 && ImageDataUrlPattern.test(Trimmed)) return Trimmed;
  return 'preset:0';
}

function SanitizeChatImage(ImageData) {
  if (typeof ImageData !== 'string') return null;
  const Trimmed = ImageData.trim();
  if (Trimmed.length === 0 || Trimmed.length > Constants.MaxChatImageLength) return null;
  return ImageDataUrlPattern.test(Trimmed) ? Trimmed : null;
}

function SanitizeChatAudio(AudioData) {
  if (typeof AudioData !== 'string') return null;
  const Trimmed = AudioData.trim();
  if (Trimmed.length === 0 || Trimmed.length > Constants.MaxChatAudioLength) return null;
  return AudioDataUrlPattern.test(Trimmed) ? Trimmed : null;
}

function SanitizeAudioDuration(Value) {
  const Sec = Math.round(Number(Value) || 0);
  return Math.max(0, Math.min(Constants.MaxChatAudioDuration, Sec));
}

function SanitizeText(Text, MaxLength = 220) {
  if (typeof Text !== 'string') return '';
  return Text.trim().replace(/[<>]/g, '').slice(0, MaxLength);
}

function ValidateTimeControl(Value) {
  const Parsed = Number(Value);
  return Constants.ValidTimeControls.includes(Parsed) ? Parsed : 0;
}

function ValidateLayout(Layout) {
  return Constants.ValidLayouts.includes(Layout) ? Layout : 'classic';
}

module.exports = {
  ComputeUserTag,
  SanitizeName,
  SanitizeAvatar,
  SanitizeChatImage,
  SanitizeChatAudio,
  SanitizeAudioDuration,
  SanitizeText,
  ValidateTimeControl,
  ValidateLayout
};
