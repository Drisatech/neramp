import React, { useState } from 'react';
import { Mic, Globe, MapPin, Volume2, MessageSquare } from 'lucide-react';
import { VoiceLanguageCode } from '../services/api';
import { SUGGESTED_MULTILINGUAL_PROMPTS } from './VoiceAssistantWidget';

export const DashboardVoiceAssistantSection: React.FC = () => {
  const [selectedLanguage, setSelectedLanguage] = useState<VoiceLanguageCode>('auto');

  const triggerVoiceAssistant = (opts: {
    autoStartMic?: boolean;
    queryText?: string;
    language?: VoiceLanguageCode;
    openPuFinder?: boolean;
  }) => {
    window.dispatchEvent(
      new CustomEvent('open-neramp-voice-assistant', {
        detail: {
          ...opts,
          language: opts.language || selectedLanguage,
        },
      })
    );
  };

  return (
    <section
      aria-labelledby="your-election-assistant-heading"
      className="bg-white rounded-xl border border-slate-200 p-5 shadow-2xs"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        {/* Left Column: Heading, Description, Language Selector, and Primary Voice Actions */}
        <div className="space-y-3 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 uppercase tracking-wider">
            <Volume2 className="w-4 h-4 text-emerald-700" />
            <span>Multilingual Voice-First Electoral Access</span>
          </div>

          <h2
            id="your-election-assistant-heading"
            className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight"
          >
            YOUR ELECTION ASSISTANT
          </h2>

          <p className="text-sm text-slate-600 leading-relaxed">
            Ask NERAMP anything about election results and updates. Speak in{' '}
            <strong className="text-slate-900">English, Hausa, Igbo, Yoruba, or Nigerian Pidgin</strong>.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {/* Prominent Microphone Button */}
            <button
              type="button"
              onClick={() => triggerVoiceAssistant({ autoStartMic: true })}
              className="inline-flex items-center gap-2.5 px-5 py-3 rounded-xl bg-emerald-800 hover:bg-emerald-700 text-white font-bold text-sm shadow-sm transition-transform active:scale-95 cursor-pointer"
            >
              <Mic className="w-5 h-5 text-amber-300" />
              <span>TALK TO NERAMP (Tap to Speak)</span>
            </button>

            {/* Personalized Polling Unit Quick Action */}
            <button
              type="button"
              onClick={() => triggerVoiceAssistant({ openPuFinder: true })}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 font-bold text-xs border border-slate-300 transition-colors cursor-pointer"
            >
              <MapPin className="w-4 h-4 text-emerald-700" />
              <span>What Is Happening in My Polling Unit?</span>
            </button>

            {/* Manual Language Selector */}
            <div className="inline-flex items-center gap-2 bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs">
              <Globe className="w-4 h-4 text-emerald-700 shrink-0" />
              <label htmlFor="dashboard-assistant-lang" className="font-semibold text-slate-700">
                Language:
              </label>
              <select
                id="dashboard-assistant-lang"
                value={selectedLanguage}
                onChange={(e) => setSelectedLanguage(e.target.value as VoiceLanguageCode)}
                className="bg-transparent font-bold text-slate-900 focus:outline-none cursor-pointer"
              >
                <option value="auto">Auto-Detect</option>
                <option value="en">English</option>
                <option value="pcm">Nigerian Pidgin</option>
                <option value="ha">Hausa</option>
                <option value="ig">Igbo</option>
                <option value="yo">Yoruba</option>
              </select>
            </div>
          </div>
        </div>

        {/* Right Column: Validated Multilingual Suggested Questions */}
        <div className="lg:w-[460px] shrink-0 bg-slate-50 rounded-xl p-3.5 border border-slate-200">
          <div className="flex items-center justify-between mb-2 text-xs text-slate-600 font-bold">
            <span className="flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5 text-emerald-700" />
              <span>Try asking in your preferred language:</span>
            </span>
            <span className="text-[11px] font-normal text-slate-500">Tap to hear answer</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {SUGGESTED_MULTILINGUAL_PROMPTS.map((q, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() =>
                  triggerVoiceAssistant({
                    queryText: q.text,
                    language: selectedLanguage === 'auto' ? q.lang : selectedLanguage,
                  })
                }
                className="p-2.5 rounded-lg bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-left transition-colors cursor-pointer"
              >
                <span className="block text-xs font-bold text-slate-900 leading-snug">
                  &ldquo;{q.text}&rdquo;
                </span>
                <span className="block text-[10px] text-slate-500 mt-0.5">{q.tag}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};
