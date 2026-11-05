import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Square,
  RotateCcw,
  Trash2,
  Send,
  Globe,
  MapPin,
  ShieldCheck,
  AlertCircle,
  X,
  Compass,
  Contrast,
  ChevronDown,
  ChevronUp,
  Radio,
} from 'lucide-react';
import { useElection } from '../context/ElectionContext';
import {
  VoiceLanguageCode,
  sendVoiceAssistantQuery,
  clearVoiceAssistantSession,
  fetchLgas,
  fetchWards,
  fetchPollingUnits,
} from '../services/api';

export interface ConversationTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: string;
  languageLabel: string;
  timestamp: string;
  dataClassification?: string;
  scopeLabel?: string;
  audioBase64?: string | null;
  audioMimeType?: string;
  bcp47?: string;
  metricsSnapshot?: any;
}

const SUPPORTED_LANGUAGES: Array<{
  code: VoiceLanguageCode;
  label: string;
  nativeLabel: string;
  bcp47: string;
}> = [
  { code: 'auto', label: 'Auto-Detect Language', nativeLabel: 'Auto (All 5 Languages)', bcp47: 'en-NG' },
  { code: 'en', label: 'English', nativeLabel: 'English (Nigeria)', bcp47: 'en-NG' },
  { code: 'pcm', label: 'Nigerian Pidgin', nativeLabel: 'Naija Pidgin', bcp47: 'en-NG' },
  { code: 'ha', label: 'Hausa', nativeLabel: 'Harshen Hausa', bcp47: 'ha-NG' },
  { code: 'ig', label: 'Igbo', nativeLabel: 'Asụsụ Igbo', bcp47: 'ig-NG' },
  { code: 'yo', label: 'Yoruba', nativeLabel: 'Èdè Yorùbá', bcp47: 'yo-NG' },
];

export const SUGGESTED_MULTILINGUAL_PROMPTS: Array<{
  text: string;
  lang: VoiceLanguageCode;
  tag: string;
}> = [
  { text: 'Who is leading in my state?', lang: 'en', tag: 'English' },
  { text: 'Wetin happen for my polling unit?', lang: 'pcm', tag: 'Nigerian Pidgin' },
  { text: 'APC get how many votes for Ajaokuta?', lang: 'pcm', tag: 'Nigerian Pidgin' },
  { text: 'Kedu onye na-edu na Kogi State?', lang: 'ig', tag: 'Igbo' },
  { text: 'Ta yaya sakamakon zabe yake a jihata?', lang: 'ha', tag: 'Hausa' },
  { text: 'Ta ni o n dari ni ipinle Kogi?', lang: 'yo', tag: 'Yoruba' },
];

export const VoiceAssistantWidget: React.FC = () => {
  const { selectedElectionId, states } = useElection();

  const [isOpen, setIsOpen] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [selectedLang, setSelectedLang] = useState<VoiceLanguageCode>('auto');
  const [detectedLangLabel, setDetectedLangLabel] = useState<string>('Auto-Detect');
  const [sessionId, setSessionId] = useState<string>(() => `neramp-vs-${Date.now()}`);

  // Voice states: IDLE | LISTENING | PROCESSING | SPEAKING
  const [voiceState, setVoiceState] = useState<'IDLE' | 'LISTENING' | 'PROCESSING' | 'SPEAKING'>('IDLE');
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [liveTranscriptPreview, setLiveTranscriptPreview] = useState('');
  const [textInput, setTextInput] = useState('');
  const [isMuted, setIsMuted] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [suggestedFollowUps, setSuggestedFollowUps] = useState<string[]>(
    SUGGESTED_MULTILINGUAL_PROMPTS.map((p) => p.text)
  );

  // Personalized Polling Unit Finder Drawer state
  const [showPuFinder, setShowPuFinder] = useState(false);
  const [puStateCode, setPuStateCode] = useState('');
  const [puLgaCode, setPuLgaCode] = useState('');
  const [puWardCode, setPuWardCode] = useState('');
  const [puCodeOrName, setPuCodeOrName] = useState('');
  const [finderLgas, setFinderLgas] = useState<any[]>([]);
  const [finderWards, setFinderWards] = useState<any[]>([]);
  const [finderPus, setFinderPus] = useState<any[]>([]);
  const [isLocatingGps, setIsLocatingGps] = useState(false);

  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [lastSpokenTurn, setLastSpokenTurn] = useState<ConversationTurn | null>(null);

  // Refs for audio recording, live speech transcript (preventing stale React closures), & playback
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<any>(null);
  const liveTranscriptRef = useRef<string>('');
  const hasSubmittedTurnRef = useRef<boolean>(false);
  const audioContextRef = useRef<AudioContext | null>(null);
  const vadIntervalRef = useRef<number | null>(null);
  const recordingTimerRef = useRef<number | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  // Scroll conversation to bottom on new turn
  useEffect(() => {
    if (isOpen) {
      transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [turns, voiceState, isOpen]);

  // Listen for custom events from the Dashboard "YOUR ELECTION ASSISTANT" section
  useEffect(() => {
    const handleOpenEvent = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      setIsOpen(true);
      if (detail.language) {
        setSelectedLang(detail.language);
      }
      if (detail.openPuFinder) {
        setShowPuFinder(true);
      }
      if (detail.autoStartMic) {
        setTimeout(() => {
          startListening();
        }, 150);
      } else if (detail.queryText) {
        handleSendQuery({
          text: detail.queryText,
          languageOverride: detail.language,
        });
      }
    };

    window.addEventListener('open-neramp-voice-assistant', handleOpenEvent);
    return () => window.removeEventListener('open-neramp-voice-assistant', handleOpenEvent);
  }, [selectedElectionId, selectedLang, sessionId, isMuted, speechRate]);

  // Load LGAs for Polling Unit Finder when state changes
  useEffect(() => {
    if (!puStateCode) {
      setFinderLgas([]);
      setPuLgaCode('');
      return;
    }
    fetchLgas(puStateCode)
      .then((res) => setFinderLgas(res.data || []))
      .catch(() => setFinderLgas([]));
  }, [puStateCode]);

  // Load Wards for Polling Unit Finder when LGA changes
  useEffect(() => {
    if (!puLgaCode) {
      setFinderWards([]);
      setPuWardCode('');
      return;
    }
    fetchWards(puLgaCode)
      .then((res) => setFinderWards(res.data || []))
      .catch(() => setFinderWards([]));
  }, [puLgaCode]);

  // Load sample Polling Units when Ward or LGA is chosen
  useEffect(() => {
    if (!puStateCode && !puLgaCode && !puWardCode) {
      setFinderPus([]);
      return;
    }
    fetchPollingUnits({
      electionId: selectedElectionId,
      state: puStateCode || undefined,
      lga: puLgaCode || undefined,
      ward: puWardCode || undefined,
      limit: 30,
    })
      .then((res) => setFinderPus(res.data || []))
      .catch(() => setFinderPus([]));
  }, [puStateCode, puLgaCode, puWardCode, selectedElectionId]);

  // Stop any active assistant speech immediately (supports interrupting the assistant)
  const stopAssistantSpeech = () => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setVoiceState((prev) => (prev === 'SPEAKING' ? 'IDLE' : prev));
  };

  // Play assistant response via Gemini WAV audio or Web Speech API fallback
  const playTurnAudio = (turn: ConversationTurn, forcePlay = false) => {
    stopAssistantSpeech();
    if (isMuted && !forcePlay) {
      setVoiceState('IDLE');
      return;
    }

    setLastSpokenTurn(turn);

    if (turn.audioBase64) {
      try {
        const mime = turn.audioMimeType || 'audio/wav';
        const audio = new Audio(`data:${mime};base64,${turn.audioBase64}`);
        audio.playbackRate = speechRate;
        audioPlayerRef.current = audio;
        setVoiceState('SPEAKING');
        audio.onended = () => {
          setVoiceState('IDLE');
          audioPlayerRef.current = null;
        };
        audio.onerror = () => {
          audioPlayerRef.current = null;
          speakWithBrowserFallback(turn.text, turn.bcp47 || 'en-NG');
        };
        audio.play().catch(() => {
          speakWithBrowserFallback(turn.text, turn.bcp47 || 'en-NG');
        });
        return;
      } catch {
        // Fallback to browser speechSynthesis
      }
    }

    speakWithBrowserFallback(turn.text, turn.bcp47 || 'en-NG');
  };

  const speakWithBrowserFallback = (text: string, bcp47: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setVoiceState('IDLE');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      // Normalize acronyms for natural Nigerian speech cadence
      const cleanText = text
        .replace(/\bPU\b/g, 'Polling Unit')
        .replace(/\bPUs\b/g, 'Polling Units')
        .replace(/\bLGA\b/g, 'Local Government')
        .replace(/\bForm EC8A\b/gi, 'Form E C 8 A');
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = bcp47 || 'en-NG';
      utterance.rate = speechRate * 0.97;
      utterance.pitch = bcp47.startsWith('yo') || bcp47.startsWith('ig') ? 1.04 : 0.96;

      const voices = window.speechSynthesis.getVoices();
      const langPrefix = (bcp47 || 'en-NG').split('-')[0].toLowerCase();
      // Prioritize realistic Nigerian voices (en-NG, Microsoft Abeo/Ezinne, Google Nigeria, ha-NG, ig-NG, yo-NG)
      const matchedVoice =
        voices.find((v) => v.lang.toLowerCase() === bcp47.toLowerCase()) ||
        voices.find((v) => /nigeria|abeo|ezinne|en-ng|ha-ng|ig-ng|yo-ng/i.test(`${v.name} ${v.lang}`)) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix) && /africa|ng|gh|ke|za/i.test(v.lang)) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ||
        voices.find((v) => v.lang.toLowerCase().includes('ng')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));

      if (matchedVoice) {
        utterance.voice = matchedVoice;
      }

      utterance.onstart = () => setVoiceState('SPEAKING');
      utterance.onend = () => setVoiceState('IDLE');
      utterance.onerror = () => setVoiceState('IDLE');
      setVoiceState('SPEAKING');
      window.speechSynthesis.speak(utterance);
    } catch {
      setVoiceState('IDLE');
    }
  };

  const cleanupAudioResources = () => {
    if (vadIntervalRef.current) {
      window.clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }
    if (recordingTimerRef.current) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (audioContextRef.current) {
      try {
        audioContextRef.current.close();
      } catch {
        // ignore
      }
      audioContextRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setAudioLevel(0);
  };

  // Start Microphone Recording (interrupts speech if currently speaking, with auto silence detection)
  const startListening = async () => {
    setErrorMessage(null);
    stopAssistantSpeech();
    cleanupAudioResources();
    setLiveTranscriptPreview('');
    liveTranscriptRef.current = '';
    hasSubmittedTurnRef.current = false;
    audioChunksRef.current = [];

    const SpeechRecognitionAPI =
      typeof window !== 'undefined'
        ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
        : null;

    // Start browser SpeechRecognition for instant real-time transcript capture
    if (SpeechRecognitionAPI) {
      try {
        const recognition = new SpeechRecognitionAPI();
        const langObj = SUPPORTED_LANGUAGES.find((l) => l.code === selectedLang);
        recognition.lang = langObj?.bcp47 || 'en-NG';
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onresult = (event: any) => {
          let fullTranscript = '';
          for (let i = 0; i < event.results.length; i++) {
            fullTranscript += event.results[i][0].transcript + ' ';
          }
          const cleaned = fullTranscript.trim();
          if (cleaned) {
            liveTranscriptRef.current = cleaned;
            setLiveTranscriptPreview(cleaned);
          }
        };
        recognition.onerror = () => {
          // Ignore SpeechRecognition errors; MediaRecorder + server multimodal STT handles audio capture
        };
        recognition.start();
        recognitionRef.current = recognition;
      } catch {
        // Ignore if browser SpeechRecognition is already active or unsupported
      }
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (recognitionRef.current) {
        // Fallback to SpeechRecognition-only mode if getUserMedia is unavailable
        setVoiceState('LISTENING');
        setRecordingSeconds(0);
        recordingTimerRef.current = window.setInterval(() => {
          setRecordingSeconds((s) => {
            if (s >= 6 && liveTranscriptRef.current.trim().length >= 2) {
              stopListening();
            }
            return s + 1;
          });
        }, 1000);
        return;
      }
      setErrorMessage(
        'Microphone recording is not supported in this browser environment. You can still type your question in English, Hausa, Igbo, Yoruba, or Nigerian Pidgin below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const preferredMime =
        typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        cleanupAudioResources();
        if (hasSubmittedTurnRef.current) return;
        hasSubmittedTurnRef.current = true;

        const capturedTextPreview = liveTranscriptRef.current.trim();
        const audioBlob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });

        if (audioBlob.size > 200) {
          const reader = new FileReader();
          reader.onloadend = async () => {
            const base64String = String(reader.result || '');
            await handleSendQuery({
              text: capturedTextPreview.length >= 2 ? capturedTextPreview : undefined,
              audioBase64: base64String || undefined,
              mimeType: audioBlob.type || 'audio/webm',
            });
          };
          reader.readAsDataURL(audioBlob);
        } else if (capturedTextPreview.length >= 2) {
          await handleSendQuery({ text: capturedTextPreview });
        } else {
          setVoiceState('IDLE');
          setErrorMessage('No speech was detected. Please tap the microphone and speak your question clearly.');
        }
      };

      // Set up Web Audio API voice activity & silence detection so speaking works naturally without requiring a second click
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          audioContextRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 512;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          let hasSpoken = false;
          let silentDurationMs = 0;
          const startedAt = Date.now();

          vadIntervalRef.current = window.setInterval(() => {
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i++) {
              sum += dataArray[i];
            }
            const avg = sum / dataArray.length;
            const normalizedLevel = Math.min(100, Math.round((avg / 65) * 100));
            setAudioLevel(normalizedLevel);

            const hasTranscriptWords = liveTranscriptRef.current.trim().length >= 3;
            if (normalizedLevel > 16 || hasTranscriptWords) {
              hasSpoken = true;
              silentDurationMs = 0;
            } else if (hasSpoken) {
              silentDurationMs += 150;
            }

            const elapsedMs = Date.now() - startedAt;
            // Auto-stop 1.8s after user finishes speaking, or after 15s max recording
            if ((hasSpoken && silentDurationMs >= 1800 && elapsedMs >= 1600) || elapsedMs >= 15000) {
              stopListening();
            }
          }, 150);
        }
      } catch {
        // Ignore if AudioContext is restricted; user can tap Stop manually
      }

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setVoiceState('LISTENING');
      setRecordingSeconds(0);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => s + 1);
      }, 1000);
    } catch (err: any) {
      cleanupAudioResources();
      if (recognitionRef.current) {
        // Keep SpeechRecognition running even if MediaRecorder failed
        setVoiceState('LISTENING');
        return;
      }
      setVoiceState('IDLE');
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setErrorMessage(
          'Microphone permission was denied. Please allow microphone access in your browser address bar, or type your question below.'
        );
      } else {
        setErrorMessage(
          `Could not access microphone (${err?.message || 'device unavailable'}). You can type your question below and NERAMP will still read the answer aloud.`
        );
      }
    }
  };

  const stopListening = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      setVoiceState('PROCESSING');
      mediaRecorderRef.current.stop();
    } else {
      cleanupAudioResources();
      const captured = liveTranscriptRef.current.trim();
      if (captured.length >= 2 && !hasSubmittedTurnRef.current) {
        hasSubmittedTurnRef.current = true;
        handleSendQuery({ text: captured });
      } else {
        setVoiceState('IDLE');
      }
    }
  };

  const handleMicButtonTap = () => {
    if (voiceState === 'LISTENING') {
      stopListening();
    } else {
      startListening();
    }
  };

  // Send either spoken audio or text query to NERAMP Voice Assistant backend
  const handleSendQuery = async (opts: {
    text?: string;
    audioBase64?: string;
    mimeType?: string;
    languageOverride?: VoiceLanguageCode;
    gpsCoordinates?: { latitude: number; longitude: number };
    customLocationContext?: any;
  }) => {
    try {
      setErrorMessage(null);
      stopAssistantSpeech();
      setVoiceState('PROCESSING');

      const langToUse = opts.languageOverride || selectedLang;
      const stObj = states.find((s) => s.code === puStateCode);
      const lgaObj = finderLgas.find((l) => l.code === puLgaCode);
      const wardObj = finderWards.find((w) => w.code === puWardCode);

      const locationContext = opts.customLocationContext || {
        stateCode: puStateCode || undefined,
        stateName: stObj?.name || undefined,
        lgaCode: puLgaCode || undefined,
        lgaName: lgaObj?.name || undefined,
        wardCode: puWardCode || undefined,
        wardName: wardObj?.name || undefined,
        pollingUnitCode: puCodeOrName || undefined,
      };

      const res = await sendVoiceAssistantQuery({
        text: opts.text,
        audioBase64: opts.audioBase64,
        mimeType: opts.mimeType,
        preferredLanguage: langToUse,
        electionId: selectedElectionId,
        sessionId,
        synthesizeAudio: !isMuted,
        selectedLocationContext: locationContext,
        gpsCoordinates: opts.gpsCoordinates,
      });

      if (res.sessionId) {
        setSessionId(res.sessionId);
      }

      const detectedName = res.languageInfo?.name || 'English';
      setDetectedLangLabel(detectedName);

      const userTurn: ConversationTurn = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: res.questionText || opts.text || 'Spoken voice query',
        language: res.detectedLanguage || 'en',
        languageLabel: detectedName,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      const assistantTurn: ConversationTurn = {
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        text: res.replyText,
        language: res.detectedLanguage || 'en',
        languageLabel: detectedName,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        dataClassification: res.dataClassification,
        scopeLabel: res.activeScope?.scopeLabel,
        audioBase64: res.audio?.audioBase64 || null,
        audioMimeType: res.audio?.mimeType || 'audio/wav',
        bcp47: res.audio?.bcp47 || 'en-NG',
        metricsSnapshot: res.metricsSnapshot,
      };

      setTurns((prev) => [...prev, userTurn, assistantTurn]);
      if (Array.isArray(res.suggestedFollowUps) && res.suggestedFollowUps.length > 0) {
        setSuggestedFollowUps(res.suggestedFollowUps);
      }
      setLiveTranscriptPreview('');
      setTextInput('');

      playTurnAudio(assistantTurn);
    } catch (err: any) {
      setVoiceState('IDLE');
      setErrorMessage(
        err?.message || 'Network or speech service interrupted. Please tap Retry or check your connection.'
      );
    }
  };

  // Voluntary GPS location lookup for "What is happening in my polling unit?"
  const handleVoluntaryGpsLookup = () => {
    if (!navigator.geolocation) {
      setErrorMessage('Geolocation is not supported on this device. Please select your State and LGA instead.');
      return;
    }
    setIsLocatingGps(true);
    setErrorMessage(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setIsLocatingGps(false);
        await handleSendQuery({
          text:
            selectedLang === 'pcm'
              ? 'Wetin happen for my polling unit near my location?'
              : 'What is happening in my polling unit near my current location?',
          gpsCoordinates: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          },
        });
      },
      () => {
        setIsLocatingGps(false);
        setErrorMessage(
          'Location permission is optional and was not granted. Please select your State, LGA, or enter your Polling Unit name/code above.'
        );
      },
      { timeout: 8000 }
    );
  };

  const handleClearConversation = async () => {
    stopAssistantSpeech();
    try {
      const res = await clearVoiceAssistantSession(sessionId);
      if (res.sessionId) setSessionId(res.sessionId);
    } catch {
      // ignore
    }
    setTurns([]);
    setLastSpokenTurn(null);
    setErrorMessage(null);
  };

  const getClassificationBadge = (classification?: string) => {
    switch (classification) {
      case 'VERIFIED_RESULTS':
        return {
          label: 'Human-Verified NERAMP Tally (Not Official INEC Declaration)',
          classes: highContrast
            ? 'bg-emerald-950 text-emerald-200 border-emerald-400'
            : 'bg-emerald-50 text-emerald-800 border-emerald-200',
        };
      case 'PRELIMINARY_OCR_PENDING_HUMAN_VERIFICATION':
        return {
          label: 'Pending Human Verification (Awaiting Verification Queue)',
          classes: highContrast
            ? 'bg-amber-950 text-amber-200 border-amber-400'
            : 'bg-amber-50 text-amber-900 border-amber-200',
        };
      case 'SOURCE_AVAILABILITY_AWAITING_UPLOAD':
      case 'NO_RESULTS_UPLOADED_YET':
        return {
          label: 'Source Availability Status (Missing Uploads ≠ Zero Votes)',
          classes: highContrast
            ? 'bg-slate-800 text-slate-200 border-slate-400'
            : 'bg-slate-100 text-slate-700 border-slate-300',
        };
      default:
        return {
          label: 'Read-Only NERAMP Electoral Information',
          classes: highContrast
            ? 'bg-slate-800 text-slate-200 border-slate-500'
            : 'bg-slate-100 text-slate-700 border-slate-200',
        };
    }
  };

  return (
    <>
      {/* Prominent Accessible Floating Button: TALK TO NERAMP */}
      <div className="fixed bottom-4 left-4 z-40 max-w-[calc(100vw-2rem)]">
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          aria-label="Talk to NERAMP Multilingual Voice Assistant in English, Hausa, Igbo, Yoruba, or Nigerian Pidgin"
          className="group flex items-center gap-3 px-4 py-3 rounded-2xl bg-emerald-900 hover:bg-emerald-800 text-white shadow-xl border-2 border-emerald-400/80 transition-transform active:scale-95 cursor-pointer focus-visible:outline-3 focus-visible:outline-amber-400"
        >
          <span className="w-11 h-11 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-sm">
            <Mic className="w-6 h-6 stroke-[2.5]" />
          </span>
          <div className="text-left pr-1">
            <span className="block text-sm font-black tracking-wide uppercase leading-tight">
              TALK TO NERAMP
            </span>
            <span className="hidden sm:block text-[11px] text-emerald-100 font-medium leading-tight max-w-[260px]">
              Ask in English, Hausa, Igbo, Yoruba, or Pidgin
            </span>
          </div>
        </button>
      </div>

      {/* Voice-First Assistant Modal / Drawer */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="neramp-voice-assistant-title"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className={`w-full sm:max-w-2xl max-h-[94vh] sm:max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl border shadow-2xl overflow-hidden transition-colors ${
              highContrast
                ? 'bg-slate-950 text-white border-amber-400'
                : 'bg-white text-slate-900 border-slate-200'
            }`}
          >
            {/* Header Bar */}
            <div
              className={`px-4 py-3.5 border-b flex items-center justify-between gap-2 ${
                highContrast
                  ? 'bg-slate-900 border-amber-400/60 text-white'
                  : 'bg-emerald-950 text-white border-emerald-900'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
                  <Radio className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 id="neramp-voice-assistant-title" className="text-sm font-bold tracking-tight truncate">
                    TALK TO NERAMP — Multilingual Voice Assistant
                  </h2>
                  <p className="text-[11px] text-emerald-200 truncate">
                    English · Hausa · Igbo · Yoruba · Nigerian Pidgin (Detected: {detectedLangLabel})
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setHighContrast((v) => !v)}
                  title="Toggle High-Contrast PWD Accessibility View"
                  aria-label="Toggle High-Contrast Mode"
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 border cursor-pointer ${
                    highContrast
                      ? 'bg-amber-400 text-slate-950 border-amber-300'
                      : 'bg-emerald-900 hover:bg-emerald-800 text-emerald-100 border-emerald-700'
                  }`}
                >
                  <Contrast className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">High Contrast</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    stopAssistantSpeech();
                    setIsOpen(false);
                  }}
                  aria-label="Close Voice Assistant"
                  className="p-2 rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Language Selector & Audio Playback Controls Bar */}
            <div
              className={`px-4 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 text-xs ${
                highContrast
                  ? 'bg-slate-900 border-slate-700 text-slate-100'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <Globe className="w-4 h-4 text-emerald-700 shrink-0" />
                <label htmlFor="voice-lang-select" className="font-bold">
                  Language:
                </label>
                <select
                  id="voice-lang-select"
                  value={selectedLang}
                  onChange={(e) => setSelectedLang(e.target.value as VoiceLanguageCode)}
                  className={`px-2.5 py-1.5 rounded-lg border font-semibold text-xs ${
                    highContrast
                      ? 'bg-slate-950 text-amber-300 border-amber-400'
                      : 'bg-white text-slate-900 border-slate-300'
                  }`}
                >
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label} — {l.nativeLabel}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Speech Speed */}
                <select
                  aria-label="Speech Playback Speed"
                  value={speechRate}
                  onChange={(e) => setSpeechRate(Number(e.target.value))}
                  className={`px-2 py-1.5 rounded-lg border font-mono text-xs ${
                    highContrast
                      ? 'bg-slate-950 text-white border-slate-600'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  <option value={0.85}>Slow (0.85x)</option>
                  <option value={1}>Normal (1.0x)</option>
                  <option value={1.15}>Fast (1.15x)</option>
                </select>

                {/* Replay Last Response */}
                <button
                  type="button"
                  disabled={!lastSpokenTurn}
                  onClick={() => lastSpokenTurn && playTurnAudio(lastSpokenTurn, true)}
                  className={`px-2.5 py-1.5 rounded-lg border font-semibold inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer ${
                    highContrast
                      ? 'bg-slate-800 border-slate-600 text-white hover:bg-slate-700'
                      : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                  title="Replay last spoken answer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Replay</span>
                </button>

                {/* Stop Speech */}
                {voiceState === 'SPEAKING' && (
                  <button
                    type="button"
                    onClick={stopAssistantSpeech}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop Speech</span>
                  </button>
                )}

                {/* Mute / Unmute */}
                <button
                  type="button"
                  onClick={() => {
                    if (!isMuted) stopAssistantSpeech();
                    setIsMuted((m) => !m);
                  }}
                  aria-label={isMuted ? 'Unmute Assistant Voice' : 'Mute Assistant Voice'}
                  className={`px-2.5 py-1.5 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    isMuted
                      ? 'bg-rose-50 border-rose-300 text-rose-800'
                      : highContrast
                      ? 'bg-slate-800 border-slate-600 text-white'
                      : 'bg-white border-slate-300 text-slate-800'
                  }`}
                >
                  {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{isMuted ? 'Muted' : 'Voice On'}</span>
                </button>

                {/* Clear Conversation */}
                {turns.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearConversation}
                    title="Clear conversation history"
                    className={`px-2.5 py-1.5 rounded-lg border font-semibold inline-flex items-center gap-1 cursor-pointer ${
                      highContrast
                        ? 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                        : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Clear</span>
                  </button>
                )}
              </div>
            </div>

            {/* Primary Voice-First Microphone Hero Control */}
            <div
              className={`px-4 py-4 border-b flex flex-col items-center text-center ${
                highContrast
                  ? 'bg-slate-900/90 border-slate-800'
                  : 'bg-gradient-to-b from-emerald-50/70 to-white border-slate-200'
              }`}
            >
              <button
                type="button"
                onClick={handleMicButtonTap}
                disabled={voiceState === 'PROCESSING'}
                aria-label={
                  voiceState === 'LISTENING'
                    ? 'Stop recording and get spoken answer'
                    : 'Tap microphone to speak your election question'
                }
                className={`w-22 h-22 rounded-full flex flex-col items-center justify-center transition-all shadow-lg cursor-pointer focus-visible:outline-4 focus-visible:outline-amber-400 ${
                  voiceState === 'LISTENING'
                    ? 'bg-rose-600 hover:bg-rose-700 text-white ring-8 ring-rose-500/30 scale-105'
                    : voiceState === 'PROCESSING'
                    ? 'bg-amber-500 text-slate-950 opacity-80 cursor-wait'
                    : voiceState === 'SPEAKING'
                    ? 'bg-emerald-700 hover:bg-emerald-800 text-white ring-8 ring-emerald-500/25'
                    : 'bg-emerald-800 hover:bg-emerald-700 text-white hover:scale-105'
                }`}
              >
                {voiceState === 'LISTENING' ? (
                  <>
                    <MicOff className="w-9 h-9 mb-0.5" />
                    <span className="text-[10px] font-bold uppercase tracking-wider">Stop ({recordingSeconds}s)</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-9 h-9 mb-0.5" />
                    <span className="text-[10px] font-bold uppercase tracking-wider">
                      {voiceState === 'SPEAKING' ? 'Interrupt' : 'Tap to Speak'}
                    </span>
                  </>
                )}
              </button>

              {/* Status Banner & Live Voice Level Meter under Microphone */}
              <div className="mt-2.5 min-h-[24px] flex flex-col items-center gap-1.5" aria-live="polite">
                {voiceState === 'LISTENING' && (
                  <>
                    <div className="w-44 h-2 rounded-full bg-slate-200 overflow-hidden border border-slate-300">
                      <div
                        className="h-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500 transition-all duration-150"
                        style={{ width: `${Math.max(12, audioLevel)}%` }}
                      />
                    </div>
                    <p className="text-xs font-bold text-rose-600">
                      Listening... Speak in English, Hausa, Igbo, Yoruba, or Pidgin (auto-sends when you pause, or tap Stop).
                    </p>
                  </>
                )}
                {voiceState === 'PROCESSING' && (
                  <p className="text-xs font-bold text-amber-700">
                    Processing your voice question and checking real NERAMP election records...
                  </p>
                )}
                {voiceState === 'SPEAKING' && (
                  <p className="text-xs font-bold text-emerald-700">
                    NERAMP is speaking in realistic Nigerian tone ({detectedLangLabel}). Tap the microphone anytime to interrupt.
                  </p>
                )}
                {voiceState === 'IDLE' && (
                  <p className={`text-xs font-medium ${highContrast ? 'text-slate-300' : 'text-slate-600'}`}>
                    Tap the microphone to ask a question by voice, or choose a question below.
                  </p>
                )}
              </div>

              {liveTranscriptPreview && (
                <div className="mt-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-xs font-medium max-w-md">
                  Heard: &ldquo;{liveTranscriptPreview}&rdquo;
                </div>
              )}

              {/* Toggleable "What is happening in my polling unit?" Helper */}
              <div className="mt-3 w-full max-w-xl">
                <button
                  type="button"
                  onClick={() => setShowPuFinder((s) => !s)}
                  className={`w-full px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between cursor-pointer ${
                    highContrast
                      ? 'bg-slate-800 border-amber-400/60 text-amber-300'
                      : 'bg-emerald-50/80 hover:bg-emerald-100/80 border-emerald-200 text-emerald-950'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-700" />
                    <span>Check My Polling Unit (&ldquo;What is happening in my polling unit?&rdquo;)</span>
                  </span>
                  {showPuFinder ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>

                {showPuFinder && (
                  <div
                    className={`mt-2 p-3 rounded-xl border text-left space-y-2.5 text-xs ${
                      highContrast
                        ? 'bg-slate-900 border-slate-700 text-white'
                        : 'bg-white border-slate-200 text-slate-800'
                    }`}
                  >
                    <p className="text-[11px] opacity-80">
                      Identify your polling unit by selecting your State/LGA/Ward, typing a PU code/name, or optionally finding nearby PUs:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={puStateCode}
                        onChange={(e) => setPuStateCode(e.target.value)}
                        className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-900 text-xs"
                      >
                        <option value="">1. Select State</option>
                        {states.map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={puLgaCode}
                        onChange={(e) => setPuLgaCode(e.target.value)}
                        disabled={!puStateCode}
                        className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-900 text-xs disabled:opacity-50"
                      >
                        <option value="">2. Select LGA</option>
                        {finderLgas.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={puWardCode}
                        onChange={(e) => setPuWardCode(e.target.value)}
                        disabled={!puLgaCode}
                        className="px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-900 text-xs disabled:opacity-50"
                      >
                        <option value="">3. Select Ward</option>
                        {finderWards.map((w) => (
                          <option key={w.code} value={w.code}>
                            {w.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {finderPus.length > 0 ? (
                        <select
                          value={puCodeOrName}
                          onChange={(e) => setPuCodeOrName(e.target.value)}
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-900 text-xs"
                        >
                          <option value="">4. Choose Polling Unit ({finderPus.length} in area)</option>
                          {finderPus.map((p) => (
                            <option key={p.id} value={p.code}>
                              {p.code} — {p.name} ({p.uploadStatus === 'UPLOADED' ? 'Uploaded' : 'Awaiting Upload'})
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={puCodeOrName}
                          onChange={(e) => setPuCodeOrName(e.target.value)}
                          placeholder="Or enter PU code / name (e.g. 29-17-01-001)"
                          className="flex-1 min-w-[200px] px-2.5 py-1.5 rounded border border-slate-300 bg-white text-slate-900 text-xs"
                        />
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          handleSendQuery({
                            text: puCodeOrName
                              ? `What is happening in polling unit ${puCodeOrName}?`
                              : 'What is happening in my polling unit?',
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                      >
                        Check My Polling Unit
                      </button>

                      <button
                        type="button"
                        onClick={handleVoluntaryGpsLookup}
                        disabled={isLocatingGps}
                        title="Optional: Use device GPS to find nearby polling units"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Compass className="w-3.5 h-3.5 text-emerald-700" />
                        <span>{isLocatingGps ? 'Locating...' : 'Nearby PU (Optional GPS)'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Error Alert Banner */}
            {errorMessage && (
              <div
                role="alert"
                className="mx-4 mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-start justify-between gap-2"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMessage(null)}
                  className="text-rose-500 hover:text-rose-800 font-bold cursor-pointer"
                >
                  ×
                </button>
              </div>
            )}

            {/* Conversation Transcript & Suggested Multilingual Questions */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {turns.length === 0 ? (
                <div className="space-y-3">
                  <p className={`text-xs font-bold uppercase tracking-wider ${highContrast ? 'text-amber-300' : 'text-slate-500'}`}>
                    Tap any question below to ask &amp; hear the answer:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {SUGGESTED_MULTILINGUAL_PROMPTS.map((item, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() =>
                          handleSendQuery({
                            text: item.text,
                            languageOverride: selectedLang === 'auto' ? item.lang : selectedLang,
                          })
                        }
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          highContrast
                            ? 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-white'
                            : 'bg-slate-50 hover:bg-emerald-50/70 border-slate-200 text-slate-900'
                        }`}
                      >
                        <span className="block text-xs font-bold">&ldquo;{item.text}&rdquo;</span>
                        <span className="block text-[11px] opacity-70 mt-0.5">{item.tag}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                turns.map((turn) => {
                  const badge = getClassificationBadge(turn.dataClassification);
                  return (
                    <div
                      key={turn.id}
                      className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}
                    >
                      <div
                        className={`max-w-[90%] rounded-2xl p-3.5 text-xs leading-relaxed ${
                          turn.role === 'user'
                            ? 'bg-emerald-800 text-white'
                            : highContrast
                            ? 'bg-slate-900 text-white border border-amber-400/60'
                            : 'bg-slate-100 text-slate-900 border border-slate-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 mb-1 text-[10px] opacity-80 font-mono">
                          <span>
                            {turn.role === 'user' ? 'You' : 'NERAMP Voice Assistant'} · {turn.languageLabel}
                          </span>
                          <span>{turn.timestamp}</span>
                        </div>

                        <p className="text-sm font-medium whitespace-pre-line">{turn.text}</p>

                        {turn.role === 'assistant' && (
                          <div className="mt-2.5 pt-2 border-t border-slate-300/50 flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-bold ${badge.classes}`}
                            >
                              <ShieldCheck className="w-3 h-3 shrink-0" />
                              <span>{badge.label}</span>
                            </span>

                            <button
                              type="button"
                              onClick={() => playTurnAudio(turn, true)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-800 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                              <span>Listen Again</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {/* Contextual Follow-up Suggestions */}
              {turns.length > 0 && suggestedFollowUps.length > 0 && (
                <div className="pt-2">
                  <span className="text-[11px] font-bold text-slate-500 block mb-1.5">
                    Follow-up questions:
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {suggestedFollowUps.map((q, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => handleSendQuery({ text: q })}
                        className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 text-emerald-950 text-xs font-semibold cursor-pointer"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div ref={transcriptEndRef} />
            </div>

            {/* Text Input Alternative Footer (for hearing-impaired or quiet environments) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (textInput.trim()) {
                  handleSendQuery({ text: textInput.trim() });
                }
              }}
              className={`p-3 border-t flex items-center gap-2 ${
                highContrast ? 'bg-slate-900 border-slate-700' : 'bg-slate-50 border-slate-200'
              }`}
            >
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Or type your question in English, Hausa, Igbo, Yoruba, or Pidgin..."
                aria-label="Type your election question"
                className={`flex-1 px-3.5 py-2.5 rounded-xl border text-xs font-medium focus:outline-2 focus:outline-emerald-600 ${
                  highContrast
                    ? 'bg-slate-950 border-amber-400 text-white placeholder:text-slate-400'
                    : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400'
                }`}
              />
              <button
                type="submit"
                disabled={!textInput.trim() || voiceState === 'PROCESSING'}
                className="px-4 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                <span>Ask</span>
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
