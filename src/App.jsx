import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, ImagePlus, Loader2, RefreshCw, Send, ShieldAlert, Stethoscope, Trash2 } from 'lucide-react';
import ChatMessage from './components/ChatMessage';
import api from './lib/api';

const STORAGE_KEY = 'eyecare_copilot_session_v2';

function generateId(prefix = 'msg') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function generateThreadId() {
  return generateId('thread');
}

function createMessage(role, content) {
  return {
    id: generateId(role),
    role,
    content,
    createdAt: new Date().toISOString(),
  };
}

function getInitialSession() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) {
      return { threadId: generateThreadId(), messages: [] };
    }
    const parsed = JSON.parse(saved);
    return {
      threadId: parsed.threadId || generateThreadId(),
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return { threadId: generateThreadId(), messages: [] };
  }
}

function App() {
  const initialSession = getInitialSession();
  const [messages, setMessages] = useState(initialSession.messages);
  const [threadId] = useState(initialSession.threadId);
  const [inputValue, setInputValue] = useState('');
  const [statusText, setStatusText] = useState('Ready for a new consultation.');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState(null);
  const [lastError, setLastError] = useState(null);
  const [pendingImage, setPendingImage] = useState(null); // { imageId, previewUrl, name }
  const [lastPayload, setLastPayload] = useState(null);

  const chatEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ threadId, messages }));
  }, [threadId, messages]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const appendMessage = (role, content) => {
    setMessages((prev) => [...prev, createMessage(role, content)]);
  };

  const sendMessage = async ({ userMessage = '', imageId = null, displayMessage = null, silentUser = false } = {}) => {
    if (!userMessage.trim() && !imageId) return;

    const trimmedMessage = userMessage.trim();
    if (!silentUser) {
      if (displayMessage) {
        appendMessage('user', displayMessage);
      } else if (trimmedMessage) {
        appendMessage('user', trimmedMessage);
      } else if (imageId) {
        appendMessage('user', '[Eye image uploaded for analysis]');
      }
    }

    const payload = {
      user_id: 'patient_001',
      thread_id: threadId,
      message: trimmedMessage || null,
      image_id: imageId || null,
    };
    setLastPayload({ ...payload, displayMessage: displayMessage || trimmedMessage || '[Eye image uploaded for analysis]' });

    setIsProcessing(true);
    setLastError(null);
    setInputValue('');
    setStatusText('Analyzing your consultation...');

    try {
      const response = await api.post('/chat', payload);
      const data = response.data || {};
      const aiMessage = typeof data === 'string' ? data : data.response || 'Response received.';
      const meta = typeof data === 'object' ? {
        reportPdfPath: data.report_pdf_path || null,
        activeProtocol: data.active_protocol || null,
        triageStatus: data.triage_status || null,
      } : {};
      setMessages((prev) => [...prev, { ...createMessage('assistant', aiMessage), meta }]);
      setStatusText(meta.reportPdfPath ? 'Diagnosis report ready.' : 'Response ready.');
    } catch (error) {
      console.error('Error sending message:', error);
      const detail = error?.response?.data?.detail || error?.message || 'Backend connection failed.';
      setLastError(detail);
      appendMessage('assistant', `I couldn't complete that request. ${detail}`);
      setStatusText('Request failed. You can retry.');
    } finally {
      setIsProcessing(false);
      inputRef.current?.focus();
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (isProcessing || isUploading) return;
    const hasText = inputValue.trim().length > 0;
    const hasImage = !!pendingImage;
    if (!hasText && !hasImage) return;

    const imageId = pendingImage?.imageId || null;
    const displayMessage = hasText && hasImage
      ? `${inputValue.trim()}\n\n[Attached eye image]`
      : hasText
        ? inputValue.trim()
        : '[Eye image uploaded for analysis]';

    // clear pending image immediately to avoid double-send
    if (pendingImage?.previewUrl) URL.revokeObjectURL(pendingImage.previewUrl);
    setPendingImage(null);

    await sendMessage({ userMessage: inputValue, imageId, displayMessage });
  };

  const handleImageUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploadError(null);
    if (!file.type.startsWith('image/')) {
      setUploadError('Please upload a valid image file.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setUploadError('Please upload an image smaller than 10MB.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsUploading(true);
    setStatusText('Uploading image securely...');

    const formData = new FormData();
    formData.append('file', file);

    try {
      const uploadRes = await api.post('/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      const previewUrl = URL.createObjectURL(file);
      if (pendingImage?.previewUrl) URL.revokeObjectURL(pendingImage.previewUrl);
      setPendingImage({ imageId: uploadRes.data.image_id, previewUrl, name: file.name });
      setStatusText('Image attached. Add a message or send to analyze.');
    } catch (error) {
      console.error('Upload failed:', error);
      appendMessage('assistant', 'Image upload failed. Please try a clear JPG, PNG, or WEBP file.');
      setStatusText('Image upload failed.');
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const clearSession = () => {
    localStorage.removeItem(STORAGE_KEY);
    if (pendingImage?.previewUrl) URL.revokeObjectURL(pendingImage.previewUrl);
    setPendingImage(null);
    setMessages([]);
    setLastError(null);
    setLastPayload(null);
    setStatusText('Session cleared. Ready for a new consultation.');
  };

  const retryLast = async () => {
    if (!lastPayload || isProcessing) return;
    await sendMessage({
      userMessage: lastPayload.message || '',
      imageId: lastPayload.image_id || null,
      displayMessage: lastPayload.displayMessage,
      silentUser: true,
    });
  };

  const quickPrompts = [
    'My eye is red and itchy. What could it be?',
    'I have a painful bump on my eyelid.',
    'What is the difference between conjunctivitis and a stye?',
    'Can you help me find an eye doctor?',
  ];

  const isInputDisabled = isProcessing || isUploading;

  return (
    <div className="min-h-screen bg-app-shell text-slate-900">
      <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-4 lg:px-8">
        <header className="rounded-3xl border border-slate-200 bg-white/90 px-6 py-5 shadow-sm backdrop-blur">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-700 text-white shadow-lg shadow-teal-700/20">
                <Stethoscope className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Agentic EyeCare Copilot</h1>
                <p className="max-w-2xl text-sm text-slate-600">
                  Guided eye triage for surface symptoms, structural analysis, and follow-up recommendations.
                </p>
              </div>
            </div>
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <div className="flex items-start gap-2">
                <ShieldAlert className="mt-0.5 h-4 w-4" />
                <span>Not for emergencies. Severe eye pain, sudden vision loss, or trauma should be treated as urgent.</span>
              </div>
            </div>
          </div>
        </header>

        <main className="mt-4 grid flex-1 gap-4 lg:grid-cols-[300px,1fr]">
          <aside className="rounded-3xl border border-slate-200 bg-white/85 p-5 shadow-sm backdrop-blur">
            <h2 className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-500">Consultation Guide</h2>
            <div className="mt-4 space-y-4 text-sm text-slate-700">
              <div className="rounded-2xl bg-slate-50 p-4">
                <p className="font-medium text-slate-900">Best results</p>
                <p className="mt-1">Use good lighting, remove glasses if possible, and describe when symptoms started.</p>
              </div>
              <div className="rounded-2xl bg-slate-50 p-4">
                <p className="font-medium text-slate-900">Privacy note</p>
                <p className="mt-1">Only upload clear eye images. Avoid sharing unrelated personal information in the chat.</p>
              </div>
              <div className="rounded-2xl bg-rose-50 p-4 text-rose-900">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4" />
                  <p>Red flags: chemical exposure, head injury, sudden blindness, or worsening swelling with fever.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={clearSession}
                className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 transition hover:border-slate-400 hover:bg-slate-50"
              >
                <Trash2 className="h-4 w-4" /> Clear consultation
              </button>
            </div>
          </aside>

          <section className="flex min-h-[70vh] flex-col rounded-3xl border border-slate-200 bg-white/90 shadow-sm backdrop-blur">
            <div className="border-b border-slate-200 px-6 py-4">
              <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <p className="text-sm font-medium text-slate-900">Clinical status</p>
                  <p className="text-sm text-slate-600">{statusText}</p>
                </div>
                <div className="flex items-center gap-2">
                  {lastError && (
                    <button
                      type="button"
                      onClick={retryLast}
                      disabled={isProcessing}
                      className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Retry
                    </button>
                  )}
                  <div className={`rounded-full px-3 py-1 text-xs font-medium ${isProcessing || isUploading ? 'bg-teal-100 text-teal-800' : lastError ? 'bg-rose-100 text-rose-800' : 'bg-slate-100 text-slate-700'}`}>
                    {isProcessing || isUploading ? 'In progress' : lastError ? 'Needs attention' : 'Ready'}
                  </div>
                </div>
              </div>
              {uploadError && <p className="mt-3 text-sm text-rose-700">{uploadError}</p>}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-6">
              {messages.length === 0 && (
                <div className="rounded-3xl bg-gradient-to-br from-teal-50 via-white to-emerald-50 p-8">
                  <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Start with symptoms or a clear eye image</h2>
                  <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                    Share one eye or both, when it started, pain level, discharge, itching, vision changes, or recent injury. For image analysis, attach a clear photo in good lighting.
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    {quickPrompts.map((qp) => (
                      <button
                        key={qp}
                        type="button"
                        disabled={isInputDisabled}
                        onClick={() => setInputValue(qp)}
                        className="rounded-full border border-teal-200 bg-white px-3 py-1.5 text-xs text-slate-700 hover:bg-teal-50 disabled:opacity-50"
                      >
                        {qp}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-6 space-y-1" aria-live="polite">
                {messages.map((message) => (
                  <ChatMessage key={message.id} role={message.role} content={message.content} createdAt={message.createdAt} meta={message.meta} />
                ))}
              </div>

              {(isProcessing || isUploading) && (
                <div className="mt-6 flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                  <Loader2 className="mt-0.5 h-4 w-4 animate-spin text-teal-700" />
                  <div>
                    <p className="font-medium text-slate-800">{isUploading ? 'Uploading image' : 'EyeCare is thinking'}</p>
                    <p className="text-xs text-slate-500">{isUploading ? 'Securely sending your image for analysis...' : 'Checking symptoms, context, and safety guidance...'}</p>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            <footer className="border-t border-slate-200 px-6 py-5">
              <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                {pendingImage && (
                  <div className="flex items-center gap-3 rounded-2xl border border-teal-200 bg-teal-50 px-3 py-2 text-sm text-teal-900">
                    <img src={pendingImage.previewUrl} alt="Attached eye" className="h-12 w-12 rounded-lg object-cover border border-teal-200" />
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{pendingImage.name || 'Eye image attached'}</p>
                      <p className="text-xs text-teal-700">Will be sent with your message</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (pendingImage.previewUrl) URL.revokeObjectURL(pendingImage.previewUrl);
                        setPendingImage(null);
                        setStatusText('Image removed.');
                      }}
                      className="text-xs font-medium text-teal-800 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                )}
                <div className="flex gap-3">
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    ref={fileInputRef}
                    onChange={handleImageUpload}
                  />
                  <button
                    type="button"
                    aria-label="Upload eye image"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isInputDisabled}
                    className="inline-flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isUploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
                  </button>
                  <label className="relative flex-1">
                    <span className="sr-only">Describe your symptoms</span>
                    <input
                      ref={inputRef}
                      type="text"
                      value={inputValue}
                      onChange={(event) => setInputValue(event.target.value)}
                      placeholder="Describe symptoms, duration, pain, discharge, or any vision change..."
                      disabled={isInputDisabled}
                      className="h-12 w-full rounded-2xl border border-slate-300 bg-white px-4 text-sm text-slate-900 outline-none transition focus:border-teal-600 focus:ring-4 focus:ring-teal-100 disabled:bg-slate-50"
                    />
                  </label>
                  <button
                    type="submit"
                    aria-label="Send message"
                    disabled={isInputDisabled || (!inputValue.trim() && !pendingImage)}
                    className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-700 text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  By continuing, you acknowledge this assistant provides decision support and does not replace a licensed clinician.
                </p>
              </form>
            </footer>
          </section>
        </main>
      </div>
    </div>
  );
}

export default App;