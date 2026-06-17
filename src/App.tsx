import React, { useState, useEffect, useRef } from 'react';
import { auth, db, signInWithGoogle, handleFirestoreError, OperationType } from './lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  addDoc,
  updateDoc,
  doc,
  getDoc,
  serverTimestamp,
  Timestamp,
  limit
} from 'firebase/firestore';
import { motion, AnimatePresence } from 'motion/react';
import {
  Send,
  Plus,
  MessageSquare,
  Image as ImageIcon,
  LogOut,
  ChefHat,
  Settings,
  MoreVertical,
  ChevronLeft,
  Sparkles,
  Search,
  User as UserIcon,
  Trash2
} from 'lucide-react';
import { detectIntent, generateGeminiContent, generateImage, Memory } from './lib/gemini';
import { UserProfile, ChatSession, Message } from './types';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [showProfileConfig, setShowProfileConfig] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        await fetchProfile(u.uid);
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const fetchProfile = async (uid: string) => {
    try {
      const docRef = doc(db, 'users', uid);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        setProfile(docSnap.data() as UserProfile);
      } else {
        setShowProfileConfig(true);
      }
    } catch (e) {
      console.error("Error fetching profile", e);
    }
  };

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, 'sessions'),
      where('userId', '==', user.uid),
      orderBy('updatedAt', 'desc')
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const sess = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as ChatSession));
      setSessions(sess);
      if (sess.length > 0 && !currentSessionId) {
        setCurrentSessionId(sess[0].id);
      }
    });
    return unsubscribe;
  }, [user]);

  useEffect(() => {
    if (!currentSessionId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'sessions', currentSessionId, 'messages'),
      orderBy('timestamp', 'asc'),
      limit(50)
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setMessages(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Message)));
    });
    return unsubscribe;
  }, [currentSessionId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !user || isSending) return;

    let sessionId = currentSessionId;
    setIsSending(true);

    try {
      // 1. Ensure session exists
      if (!sessionId) {
        const sessionRef = await addDoc(collection(db, 'sessions'), {
          userId: user.uid,
          title: input.slice(0, 30) + '...',
          summary: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        sessionId = sessionRef.id;
        setCurrentSessionId(sessionId);
      }

      const userMessage: Message = {
        role: 'user',
        content: input,
        timestamp: Timestamp.now() as any
      };

      const msgInput = input;
      setInput('');

      // Add user message to Firestore
      await addDoc(collection(db, 'sessions', sessionId, 'messages'), {
        ...userMessage,
        timestamp: serverTimestamp()
      });

      // Update session timestamp
      await updateDoc(doc(db, 'sessions', sessionId), {
        updatedAt: serverTimestamp()
      });

      // 2. AI Logic
      const memory: Memory = profile ? {
        brandName: profile.brandName,
        productType: profile.productType,
        targetMarket: profile.targetMarket,
        visualStyle: profile.visualStyle
      } : {};

      const intentResponse = await detectIntent(msgInput, memory);

      let assistantResponse: Message;

      if (intentResponse.intent === 'IMAGE') {
        const imageUrl = await generateImage(intentResponse.expandedPrompt);
        assistantResponse = {
          role: 'assistant',
          content: intentResponse.reason || "Berikut adalah desain visual yang saya buat untuk Anda.",
          mode: 'IMAGE',
          imageUrl: imageUrl || undefined,
          expandedPrompt: intentResponse.expandedPrompt,
          timestamp: Timestamp.now() as any
        };
      } else {
        const systemInstruction = `Anda adalah KulinaChat AI Router v2.
Assistant bisnis kuliner Indonesia.
Memory: ${JSON.stringify(memory)}
Karakter: Praktis, menjual, modern, tidak terlalu teknis, membantu closing.
Gunakan Bahasa Indonesia natural.`;
        
        const aiText = await generateGeminiContent(msgInput, systemInstruction);
        assistantResponse = {
          role: 'assistant',
          content: aiText || "Maaf, saya tidak bisa menanggapi saat ini.",
          mode: 'CHAT',
          timestamp: Timestamp.now() as any
        };
      }

      // Add assistant message to Firestore
      await addDoc(collection(db, 'sessions', sessionId, 'messages'), {
        ...assistantResponse,
        timestamp: serverTimestamp()
      });

    } catch (error) {
      console.error("Error sending message", error);
      handleFirestoreError(error, OperationType.WRITE, 'sessions/messages');
    } finally {
      setIsSending(false);
    }
  };

  const createNewSession = () => {
    setCurrentSessionId(null);
    setMessages([]);
    setInput('');
  };

  if (loading) return <div className="h-screen w-screen flex items-center justify-center bg-slate-50"><Sparkles className="animate-pulse text-orange-500" size={48} /></div>;

  if (!user) {
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center bg-slate-50 overflow-hidden relative">
        <div className="absolute top-0 left-0 w-full h-full opacity-5 pointer-events-none bg-[url('https://www.transparenttextures.com/patterns/cubes.png')]"></div>
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="z-10 text-center px-4"
        >
          <div className="bg-white p-8 rounded-3xl shadow-xl max-w-md w-full border border-slate-100">
            <ChefHat size={64} className="mx-auto text-orange-500 mb-6" />
            <h1 className="text-4xl font-serif font-bold text-slate-900 mb-2">KulinaChat <span className="text-orange-500">v2</span></h1>
            <p className="text-slate-600 mb-8 leading-relaxed">AI Strategic Partner untuk Bisnis Kuliner Indonesia. Modern, Visual, & Praktis.</p>
            <button 
              onClick={signInWithGoogle}
              className="w-full flex items-center justify-center gap-3 bg-slate-900 text-white py-4 rounded-2xl font-bold hover:bg-slate-800 transition-all shadow-lg hover:shadow-xl active:scale-95"
            >
              <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/split-screen/google.svg" className="w-6 h-6 bg-white rounded-full p-0.5" alt="Google" />
              Mulai Petualangan Kuliner
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden font-sans">
      {/* Sidebar */}
      <aside className="w-80 bg-white border-r border-slate-200 flex flex-col hidden md:flex">
        <div className="p-6 border-bottom">
          <div className="flex items-center gap-3 mb-6">
            <div className="bg-orange-500 p-2 rounded-xl text-white">
              <ChefHat size={24} />
            </div>
            <h2 className="text-xl font-serif font-bold text-slate-900">KulinaChat</h2>
          </div>
          <button 
            onClick={createNewSession}
            className="w-full flex items-center justify-center gap-2 bg-orange-500 text-white py-3 rounded-xl font-bold hover:bg-orange-600 transition-all shadow-md active:scale-95"
          >
            <Plus size={20} /> Chat Baru
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-1">
          <p className="text-[10px] uppercase tracking-widest font-bold text-slate-400 px-2 mb-2">Riwayat Percakapan</p>
          {sessions.map((s) => (
            <button
              key={s.id}
              onClick={() => setCurrentSessionId(s.id)}
              className={`w-full text-left p-3 rounded-xl flex items-center gap-3 transition-all group ${currentSessionId === s.id ? 'bg-orange-50 text-orange-900 border border-orange-100' : 'hover:bg-slate-100 text-slate-600'}`}
            >
              <MessageSquare size={18} className={currentSessionId === s.id ? 'text-orange-500' : 'text-slate-400'} />
              <span className="truncate flex-1 text-sm font-medium">{s.title}</span>
            </button>
          ))}
        </div>

        <div className="p-4 border-t border-slate-100">
          <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 border border-slate-100">
            <div className="w-10 h-10 rounded-full bg-slate-200 overflow-hidden">
               {user.photoURL ? <img src={user.photoURL} alt="User" /> : <UserIcon size={24} className="m-2 text-slate-400" />}
            </div>
            <div className="flex-1 overflow-hidden">
              <p className="text-sm font-bold text-slate-900 truncate">{user.displayName || user.email}</p>
              <p className="text-xs text-slate-500 truncate">SME Owner</p>
            </div>
            <button 
              onClick={() => auth.signOut()}
              className="text-slate-400 hover:text-red-500 p-1 rounded-lg hover:bg-white transition-all"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col relative bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] bg-opacity-5">
        
        {/* Header */}
        <header className="h-16 bg-white/80 backdrop-blur-md border-b border-slate-200 px-6 flex items-center justify-between sticky top-0 z-20">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-slate-900 font-serif">
              {currentSessionId ? sessions.find(s => s.id === currentSessionId)?.title : 'New Session'}
            </h3>
          </div>
          <div className="flex items-center gap-4">
            <button 
              onClick={() => setShowProfileConfig(true)}
              className="flex items-center gap-2 px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-sm font-bold hover:bg-slate-200 transition-all border border-slate-200"
            >
              <Settings size={16} /> Brand Profile
            </button>
          </div>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {messages.length === 0 && !isSending && (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto">
              <div className="bg-white p-8 rounded-3xl border border-slate-100 shadow-sm">
                <Sparkles size={48} className="text-orange-500 mx-auto mb-4" />
                <h4 className="text-2xl font-serif font-bold text-slate-900 mb-2">Halo! KulinaChat di sini.</h4>
                <p className="text-slate-600 mb-6">Mau buat banner promo baru? Atau cari strategi marketing buat warung kamu? Saya siap membantu!</p>
                <div className="flex flex-wrap gap-2 justify-center">
                  <button onClick={() => setInput("Buatkan ide promo Ramadhan untuk catering saya")} className="px-4 py-2 bg-slate-50 hover:bg-orange-50 hover:text-orange-900 rounded-full border border-slate-200 text-xs font-bold transition-all">Promo Ramadhan</button>
                  <button onClick={() => setInput("Bikin banner hero image untuk website frozen food")} className="px-4 py-2 bg-slate-50 hover:bg-orange-50 hover:text-orange-900 rounded-full border border-slate-200 text-xs font-bold transition-all">Banner Web</button>
                  <button onClick={() => setInput("Bagaimana cara meningkatkan reseller makanan?")} className="px-4 py-2 bg-slate-50 hover:bg-orange-50 hover:text-orange-900 rounded-full border border-slate-200 text-xs font-bold transition-all">Strategi Reseller</button>
                </div>
              </div>
            </div>
          )}

          {messages.map((m, idx) => (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              key={idx}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div className={`max-w-[85%] md:max-w-2xl flex gap-3 ${m.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}>
                <div className={`w-8 h-8 rounded-lg flex-shrink-0 flex items-center justify-center ${m.role === 'user' ? 'bg-slate-900 text-white' : 'bg-orange-500 text-white'}`}>
                  {m.role === 'user' ? <UserIcon size={16} /> : <ChefHat size={16} />}
                </div>
                <div className={`space-y-2 ${m.role === 'user' ? 'text-right' : 'text-left'}`}>
                  <div className={`rounded-2xl p-4 shadow-sm border ${m.role === 'user' ? 'bg-slate-900 text-white border-slate-800' : 'bg-white text-slate-800 border-slate-100'}`}>
                    <p className="text-sm leading-relaxed whitespace-pre-wrap">{m.content}</p>
                    
                    {m.imageUrl && (
                      <div className="mt-4 space-y-2">
                        <div className="relative group rounded-xl overflow-hidden border border-slate-200 shadow-lg">
                          <img 
                            src={m.imageUrl} 
                            alt="Generated promotion" 
                            className="w-full h-auto object-cover"
                            referrerPolicy="no-referrer"
                          />
                          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3">
                             <a href={m.imageUrl} download="kulina-design.png" className="bg-white text-slate-900 p-2 rounded-full hover:scale-110 transition-transform">
                               <ImageIcon size={20} />
                             </a>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 p-2 bg-slate-50 rounded-lg border border-slate-100">
                          <Sparkles size={14} className="text-orange-500" />
                          <p className="text-[10px] font-mono text-slate-500 uppercase tracking-tighter">Expanded Prompt: {m.expandedPrompt?.slice(0, 50)}...</p>
                        </div>
                      </div>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest px-1">
                    {m.timestamp?.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
            </motion.div>
          ))}
          {isSending && (
            <div className="flex justify-start">
              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-lg bg-orange-500 text-white flex items-center justify-center animate-pulse">
                  <ChefHat size={16} />
                </div>
                <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm flex items-center gap-2">
                  <span className="w-2 h-2 bg-orange-500 rounded-full animate-bounce"></span>
                  <span className="w-2 h-2 bg-orange-500 rounded-full animate-bounce [animation-delay:0.2s]"></span>
                  <span className="w-2 h-2 bg-orange-500 rounded-full animate-bounce [animation-delay:0.4s]"></span>
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Input Area */}
        <div className="p-6 bg-white/80 backdrop-blur-md border-t border-slate-200">
          <form onSubmit={handleSendMessage} className="max-w-4xl mx-auto relative group">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Tulis pesan atau minta buatkan desain..."
              className="w-full bg-slate-100 border-2 border-transparent focus:border-orange-500 focus:bg-white rounded-2xl py-4 pl-6 pr-16 text-slate-900 outline-none transition-all shadow-inner placeholder:text-slate-400"
              disabled={isSending}
            />
            <button 
              type="submit"
              disabled={!input.trim() || isSending}
              className="absolute right-2 top-2 bottom-2 aspect-square flex items-center justify-center bg-slate-900 text-white rounded-xl hover:bg-orange-500 transition-all disabled:opacity-50 active:scale-95 shadow-md"
            >
              <Send size={20} />
            </button>
          </form>
          <p className="text-center text-[10px] text-slate-400 font-bold mt-4 uppercase tracking-widest">KulinaChat v2 AI Strategic Router • Visual B2B Engine v1.0</p>
        </div>
      </main>

      {/* Profile Overlays */}
      <AnimatePresence>
        {showProfileConfig && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
             <motion.div 
               initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
               className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
               onClick={() => profile && setShowProfileConfig(false)}
             />
             <motion.div 
               initial={{ scale: 0.95, opacity: 0 }}
               animate={{ scale: 1, opacity: 1 }}
               exit={{ scale: 0.95, opacity: 0 }}
               className="bg-white rounded-3xl shadow-2xl w-full max-w-lg z-10 overflow-hidden border border-slate-100"
             >
               <div className="p-8 bg-slate-900 text-white flex items-center justify-between">
                  <div>
                    <h5 className="text-2xl font-serif font-bold">Brand Profile</h5>
                    <p className="text-slate-400 text-sm">Beri tahu KulinaChat tentang bisnis Anda.</p>
                  </div>
                  <ChefHat size={32} className="text-orange-500" />
               </div>
               <div className="p-8 space-y-5">
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Nama Bisnis / Brand</label>
                    <input 
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:border-orange-500 transition-all"
                      placeholder="Contoh: Catering Ibu Ani"
                      value={profile?.brandName || ''}
                      onChange={(e) => setProfile(prev => ({ ...prev!, brandName: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Jenis Produk</label>
                    <input 
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:border-orange-500 transition-all"
                      placeholder="Contoh: Frozen Food & Snack"
                      value={profile?.productType || ''}
                      onChange={(e) => setProfile(prev => ({ ...prev!, productType: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Target Market</label>
                    <input 
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:border-orange-500 transition-all"
                      placeholder="Contoh: Ibu Rumah Tangga & Kantor"
                      value={profile?.targetMarket || ''}
                      onChange={(e) => setProfile(prev => ({ ...prev!, targetMarket: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Visual Style (Mood)</label>
                    <select 
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 outline-none focus:border-orange-500 transition-all"
                      value={profile?.visualStyle || 'Modern & Clean'}
                      onChange={(e) => setProfile(prev => ({ ...prev!, visualStyle: e.target.value }))}
                    >
                      <option>Modern & Clean</option>
                      <option>Traditional & Warm</option>
                      <option>Premium & Elegant</option>
                      <option>Playfull & Colorful</option>
                    </select>
                  </div>
                  <button 
                    onClick={async () => {
                      if (!user || !profile?.brandName) return;
                      const p = {
                        userId: user.uid,
                        brandName: profile.brandName,
                        productType: profile.productType || '',
                        targetMarket: profile.targetMarket || '',
                        visualStyle: profile.visualStyle || 'Modern & Clean',
                        updatedAt: serverTimestamp()
                      };
                      
                      const { setDoc, doc: fDoc } = await import('firebase/firestore');
                      await setDoc(fDoc(db, 'users', user.uid), p);
                      
                      const updatedProfile = { ...p, updatedAt: Timestamp.now() } as any;
                      setProfile(updatedProfile);
                      setShowProfileConfig(false);
                    }}
                    className="w-full bg-slate-900 text-white py-4 rounded-2xl font-bold hover:bg-orange-500 transition-all shadow-lg mt-4 active:scale-95"
                  >
                    Simpan Profile
                  </button>
               </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
