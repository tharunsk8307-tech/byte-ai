import React, { useRef, useState } from 'react';
import { Mic, Square, Upload, Volume2 } from 'lucide-react';
import { authFetch, getAuthToken } from '../lib/firebase.ts';
import { ResultActionBar } from '../components/ResultActionBar.tsx';

export function VoiceView() {
  const [recording, setRecording] = useState(false);
  const [language, setLanguage] = useState<'auto' | 'en' | 'ta'>('auto');
  const [transcript, setTranscript] = useState('');
  const [transcribing, setTranscribing] = useState(false);

  const [ttsText, setTtsText] = useState('');
  const [voice, setVoice] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [synthesizing, setSynthesizing] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const uploadAudioBlob = async (blob: Blob, filename: string) => {
    setTranscribing(true);
    setError(null);
    try {
      const token = await getAuthToken();
      const form = new FormData();
      form.append('audio', blob, filename);
      form.append('language', language);
      const res = await fetch('/api/v1/voice/transcribe', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Transcription failed.');
      setTranscript(data.transcript || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transcription error.');
    } finally {
      setTranscribing(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        uploadAudioBlob(blob, 'recording.webm');
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setRecording(true);
    } catch {
      setError('Microphone permission was denied or unavailable. You can upload an audio file instead.');
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const synthesizeSpeech = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ttsText.trim()) return;
    setSynthesizing(true);
    setError(null);
    try {
      const res = await authFetch('/api/v1/voice/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: ttsText.trim(),
          voice,
          language: language === 'ta' ? 'ta-IN' : 'en-US',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Speech synthesis failed.');
      setAudioUrl(`data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speech synthesis failed.');
    } finally {
      setSynthesizing(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 lg:px-8 space-y-6">
      <div>
        <h2 className="font-display text-2xl font-semibold text-slate-900 dark:text-white">Voice Assistant</h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Multilingual speech-to-text transcription and natural text-to-speech playback supporting English and Tamil.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* STT Card */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 dark:border-white/[0.07] dark:bg-[#141222]">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Speech to Text</h3>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as 'auto' | 'en' | 'ta')}
              className="rounded-md border border-slate-300 bg-transparent px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-[#0E0C18]"
            >
              <option value="auto">Auto detect</option>
              <option value="en">English</option>
              <option value="ta">Tamil</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-3">
            {recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-rose-700"
              >
                <Square className="h-4 w-4" />
                <span>Stop Recording</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={startRecording}
                disabled={transcribing}
                className="inline-flex items-center gap-2 rounded-lg bg-[#7C5CFF] px-4 py-2.5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50 dark:bg-[#7C5CFF]"
              >
                <Mic className="h-4 w-4" />
                <span>Record Audio</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={transcribing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Upload className="h-4 w-4" />
              <span>Upload Audio</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) uploadAudioBlob(f, f.name);
                e.target.value = '';
              }}
            />
          </div>

          {transcribing && <p className="text-xs text-slate-500">Transcribing audio...</p>}

          <textarea
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            rows={7}
            placeholder="Your transcription will appear here..."
            className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-[#0E0C18]"
          />
          {transcript && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setTtsText(transcript.slice(0, 1500))}
                className="text-xs font-medium text-indigo-600 hover:underline dark:text-[#A78BFA]"
              >
                Send transcript to Text-to-Speech
              </button>
              <ResultActionBar
                title="Voice Transcript"
                content={transcript}
                chatPromptPrefix="Summarize or answer based on this voice transcript:"
                filename="voice-transcript"
              />
            </div>
          )}
        </div>

        {/* TTS Card */}
        <form
          onSubmit={synthesizeSpeech}
          className="rounded-xl border border-slate-200 bg-white p-6 space-y-4 dark:border-white/[0.07] dark:bg-[#141222]"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Text to Speech</h3>
            <select
              value={voice}
              onChange={(e) => setVoice(e.target.value as 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr')}
              className="rounded-md border border-slate-300 bg-transparent px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-[#0E0C18]"
            >
              {['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <textarea
            value={ttsText}
            onChange={(e) => setTtsText(e.target.value)}
            rows={7}
            placeholder="Enter text to synthesize into spoken WAV audio..."
            className="w-full rounded-lg border border-slate-300 bg-transparent p-3 text-sm focus:border-indigo-500 focus:outline-none dark:border-slate-700"
          />

          <button
            type="submit"
            disabled={synthesizing || !ttsText.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#7C5CFF] px-4 py-2.5 text-sm font-medium text-white hover:brightness-110 disabled:opacity-50 dark:bg-[#7C5CFF]"
          >
            <Volume2 className="h-4 w-4" />
            <span>{synthesizing ? 'Generating audio...' : 'Generate Speech'}</span>
          </button>

          {audioUrl && (
            <div className="pt-2">
              <audio controls src={audioUrl} className="w-full" />
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
