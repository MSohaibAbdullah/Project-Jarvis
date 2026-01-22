
import React, { useState, useEffect, useCallback } from 'react';
import { Project, Thread, ChatMessage, ReasoningMode } from './types';
import ProjectList from './components/ProjectList';
import ThreadList from './components/ThreadList';
import ChatArea from './components/ChatArea';
import VoiceMessageOverlay from './components/VoiceMessageOverlay';
import { gemini } from './services/gemini';

const App: React.FC = () => {
  const [projects, setProjects] = useState<Project[]>(() => {
    const saved = localStorage.getItem('jarvis_v3_projects');
    if (saved) return JSON.parse(saved);
    
    const initialThread: Thread = {
      id: 'main',
      title: 'Discussion',
      history: [],
      updatedAt: Date.now()
    };
    return [{
      id: 'default',
      name: 'Primary Workspace',
      description: '',
      files: [],
      threads: [initialThread],
      createdAt: Date.now()
    }];
  });

  const [activeProjectId, setActiveProjectId] = useState(projects[0].id);
  const [activeThreadId, setActiveThreadId] = useState(projects[0].threads[0].id);
  const [reasoningMode, setReasoningMode] = useState<ReasoningMode>('Standard');
  const [isVoiceMode, setIsVoiceMode] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamingMessage, setStreamingMessage] = useState<string>('');
  const [showGlobalSettings, setShowGlobalSettings] = useState(false);
  const [userApiKey, setUserApiKey] = useState(() => localStorage.getItem('jarvis_user_api_key') || '');
  const [isSidebarsCollapsed, setIsSidebarsCollapsed] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const activeProject = projects.find(p => p.id === activeProjectId) || projects[0];
  const activeThread = activeProject.threads.find(t => t.id === activeThreadId) || activeProject.threads[0];

  useEffect(() => {
    localStorage.setItem('jarvis_v3_projects', JSON.stringify(projects));
  }, [projects]);

  useEffect(() => {
    localStorage.setItem('jarvis_user_api_key', userApiKey);
  }, [userApiKey]);

  const onUpdateProject = (id: string, updates: Partial<Project>) => {
    setProjects(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
  };

  const addMessageToHistory = useCallback((msg: ChatMessage) => {
    setProjects(prev => prev.map(p => {
      if (p.id === activeProjectId) {
        return {
          ...p,
          threads: p.threads.map(t => t.id === activeThreadId ? { ...t, history: [...t.history, msg], updatedAt: Date.now() } : t)
        };
      }
      return p;
    }));
  }, [activeProjectId, activeThreadId]);

  const handleSendMessage = async (content: string) => {
    const userMsg: ChatMessage = { id: Math.random().toString(), role: 'user', content, timestamp: Date.now() };
    addMessageToHistory(userMsg);
    
    setIsGenerating(true);
    setStreamingMessage('');

    try {
      if (content.toLowerCase().startsWith('/gen ')) {
        const prompt = content.substring(5).trim();
        const imageUrl = await gemini.generateImage(prompt, userApiKey);
        const assistMsg: ChatMessage = { 
          id: Math.random().toString(), 
          role: 'assistant', 
          content: `Generated asset based on: **${prompt}**`, 
          imageUrl,
          type: 'image',
          timestamp: Date.now() 
        };
        addMessageToHistory(assistMsg);
      } else {
        let fullReply = '';
        const stream = gemini.generateTextStream(activeProject, activeThread, content, reasoningMode, userApiKey);
        
        for await (const chunk of stream) {
          fullReply += chunk;
          setStreamingMessage(fullReply);
        }

        const assistMsg: ChatMessage = { id: Math.random().toString(), role: 'assistant', content: fullReply, timestamp: Date.now() };
        addMessageToHistory(assistMsg);
      }

      setStreamingMessage('');

      if (activeThread.history.length < 3) {
        const title = await gemini.generateTitle([...activeThread.history, userMsg], userApiKey);
        updateThreadTitle(activeThreadId, title);
      }
    } catch (e) {
      console.error(e);
      addMessageToHistory({ id: 'err', role: 'assistant', content: 'Connection node failure. System recovery initiated.', timestamp: Date.now() });
    } finally { 
      setIsGenerating(false); 
      setStreamingMessage('');
    }
  };

  const updateThreadTitle = (threadId: string, title: string) => {
    setProjects(prev => prev.map(p => ({
      ...p,
      threads: p.threads.map(t => t.id === threadId ? { ...t, title } : t)
    })));
  };

  const handleVoiceMessage = async (audioBase64: string, mimeType: string) => {
    setIsGenerating(true);
    setIsVoiceMode(false);
    try {
      const result = await gemini.processVoiceMessage(audioBase64, mimeType, activeProject, activeThread, userApiKey);
      
      const userMsg: ChatMessage = { 
        id: Math.random().toString(), 
        role: 'user', 
        content: result.transcription, 
        timestamp: Date.now(),
        type: 'voice'
      };
      addMessageToHistory(userMsg);

      const assistMsg: ChatMessage = { 
        id: Math.random().toString(), 
        role: 'assistant', 
        content: result.reply, 
        timestamp: Date.now() 
      };
      addMessageToHistory(assistMsg);

      if (activeThread.history.length < 3) {
        const title = await gemini.generateTitle([...activeThread.history, userMsg], userApiKey);
        updateThreadTitle(activeThreadId, title);
      }
    } catch (e) {
      console.error(e);
      addMessageToHistory({ id: 'err', role: 'assistant', content: 'Neural audio decoding failure.', timestamp: Date.now() });
    } finally {
      setIsGenerating(false);
    }
  };

  const createNewThread = (projectId: string) => {
    const newThread: Thread = {
      id: Math.random().toString(36).substr(2, 9),
      title: 'New Discussion',
      history: [],
      updatedAt: Date.now()
    };
    setProjects(prev => prev.map(p => p.id === projectId ? { ...p, threads: [newThread, ...p.threads] } : p));
    setActiveThreadId(newThread.id);
  };

  return (
    <div className="flex h-screen w-full bg-white overflow-hidden text-slate-900 font-sans antialiased">
      {/* Desktop Sidebar */}
      <div className={`hidden lg:flex h-full transition-all duration-300 ${isSidebarsCollapsed ? 'w-16' : 'w-80'}`}>
        <ProjectList 
          projects={projects} 
          activeProjectId={activeProjectId} 
          onSelectProject={(id) => {
            setActiveProjectId(id);
            const proj = projects.find(p => p.id === id);
            if (proj && proj.threads.length > 0) setActiveThreadId(proj.threads[0].id);
          }}
          onCreateProject={(name) => {
            const id = Math.random().toString(36).substr(2, 9);
            const initialThread: Thread = { id: 'main', title: 'Start', history: [], updatedAt: Date.now() };
            setProjects(prev => [...prev, { id, name, description: '', files: [], threads: [initialThread], createdAt: Date.now() }]);
            setActiveProjectId(id);
            setActiveThreadId(initialThread.id);
          }}
          onUpdateProject={onUpdateProject}
          onOpenGlobalSettings={() => setShowGlobalSettings(true)}
          onToggleCollapse={() => setIsSidebarsCollapsed(!isSidebarsCollapsed)}
          isCollapsed={isSidebarsCollapsed}
        />

        <ThreadList 
          threads={activeProject.threads}
          activeThreadId={activeThreadId}
          onSelectThread={setActiveThreadId}
          onCreateThread={() => createNewThread(activeProjectId)}
          projectName={activeProject.name}
          isCollapsed={isSidebarsCollapsed}
        />
      </div>

      {/* Mobile Drawer */}
      {isMobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-[100] flex">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setIsMobileMenuOpen(false)}></div>
          <div className="relative w-80 h-full bg-white flex animate-in slide-in-from-left duration-300">
            <ProjectList 
              projects={projects} 
              activeProjectId={activeProjectId} 
              onSelectProject={(id) => {
                setActiveProjectId(id);
                const proj = projects.find(p => p.id === id);
                if (proj && proj.threads.length > 0) setActiveThreadId(proj.threads[0].id);
              }}
              onCreateProject={(name) => {
                const id = Math.random().toString(36).substr(2, 9);
                const initialThread: Thread = { id: 'main', title: 'Start', history: [], updatedAt: Date.now() };
                setProjects(prev => [...prev, { id, name, description: '', files: [], threads: [initialThread], createdAt: Date.now() }]);
                setActiveProjectId(id);
                setActiveThreadId(initialThread.id);
              }}
              onUpdateProject={onUpdateProject}
              onOpenGlobalSettings={() => {setShowGlobalSettings(true); setIsMobileMenuOpen(false);}}
              onToggleCollapse={() => {}}
              isCollapsed={false}
            />
            <ThreadList 
              threads={activeProject.threads}
              activeThreadId={activeThreadId}
              onSelectThread={(id) => {setActiveThreadId(id); setIsMobileMenuOpen(false);}}
              onCreateThread={() => {createNewThread(activeProjectId); setIsMobileMenuOpen(false);}}
              projectName={activeProject.name}
              isCollapsed={false}
            />
          </div>
        </div>
      )}
      
      <main className="flex-1 flex flex-col relative h-full bg-white">
        <header className="h-14 px-4 lg:px-8 border-b border-slate-50 flex items-center justify-between bg-white/80 backdrop-blur-md z-10">
          <div className="flex items-center space-x-3">
            <button 
              onClick={() => setIsMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-500 hover:text-black transition-colors"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <div className="w-1.5 h-1.5 bg-black rounded-full animate-pulse"></div>
            <h2 className="text-[10px] font-black tracking-[0.2em] uppercase truncate max-w-[150px] lg:max-w-[300px]">{activeThread.title}</h2>
          </div>
          
          <div className="flex items-center space-x-2 lg:space-x-4">
            <button 
              onClick={() => setReasoningMode(reasoningMode === 'Standard' ? 'High Reasoning' : 'Standard')}
              className={`text-[8px] lg:text-[9px] font-black uppercase tracking-widest px-2 py-1 lg:px-3 lg:py-1.5 rounded-full transition-all border ${reasoningMode === 'High Reasoning' ? 'bg-black border-black text-white' : 'bg-slate-50 border-slate-100 text-slate-400 hover:text-black hover:border-slate-300'}`}
            >
              <span className="hidden sm:inline">{reasoningMode === 'High Reasoning' ? 'High Intelligence' : 'Standard Mode'}</span>
              <span className="sm:hidden">{reasoningMode === 'High Reasoning' ? 'High IQ' : 'Std'}</span>
            </button>
          </div>
        </header>

        <ChatArea 
          history={activeThread.history} 
          onSendMessage={handleSendMessage} 
          isGenerating={isGenerating} 
          streamingMessage={streamingMessage}
          onOpenVoice={() => setIsVoiceMode(true)}
        />

        {isVoiceMode && (
          <VoiceMessageOverlay 
            onClose={() => setIsVoiceMode(false)} 
            onSendVoice={handleVoiceMessage}
          />
        )}

        {showGlobalSettings && (
          <div className="fixed inset-0 bg-white/80 backdrop-blur-2xl z-[150] flex items-center justify-center p-4">
            <div className="bg-white border border-slate-100 rounded-[24px] shadow-2xl w-full max-w-sm p-8 animate-in zoom-in-95 duration-300">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-lg font-black tracking-tight uppercase">System Core</h2>
                <button onClick={() => setShowGlobalSettings(false)} className="text-slate-300 hover:text-black transition-colors">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
              <div className="space-y-6">
                <div>
                  <label className="text-[9px] font-black text-slate-400 uppercase tracking-[0.2em] block mb-2">Access Key</label>
                  <input 
                    type="password"
                    className="w-full bg-slate-50 border-none rounded-xl p-3 text-sm outline-none focus:ring-1 focus:ring-slate-100 transition-all font-mono"
                    placeholder="Enter Key..."
                    value={userApiKey}
                    onChange={(e) => setUserApiKey(e.target.value)}
                  />
                </div>
                <button 
                  onClick={() => setShowGlobalSettings(false)}
                  className="w-full py-3.5 bg-black text-white text-[10px] font-black uppercase tracking-[0.2em] rounded-xl transition-all"
                >
                  Verify Protocol
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default App;
