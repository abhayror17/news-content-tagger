import React, { useState, useCallback, useRef } from 'react';
import ReactDOM from 'react-dom/client';
// FIX: Import GenerateContentResponse to properly type the API response.
import { GoogleGenAI, GenerateContentResponse } from "@google/genai";

interface Segment {
  time: string;
  type: 'News' | 'Ad';
  details?: Record<string, string>;
}

interface Report {
  time: string;
  details: Record<string, string>;
}

interface Source {
  uri: string;
  title: string;
}

interface Progress {
    step: string;
    percent: number;
}

/**
 * Converts HH:MM:SS string to seconds.
 */
const timeToSeconds = (time: string): number => {
    const parts = time.split(':').map(Number);
    if (parts.length === 3) {
        return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    return 0;
};

/**
 * Helper function to seek a video element to a specific time.
 */
const seekToTime = (video: HTMLVideoElement, time: number): Promise<void> => {
    return new Promise((resolve) => {
        const handler = () => {
            video.removeEventListener('seeked', handler);
            resolve();
        };
        video.addEventListener('seeked', handler);
        video.currentTime = time;
    });
};

/**
 * Extracts frames from a video file at a specified interval, optionally within a specific time range.
 */
const processVideoIntoFrames = async (
  videoFile: File, 
  secondsPerFrame: number,
  onProgress: (progress: number) => void,
  range?: { start: number, end: number }
): Promise<any[]> => {
    const video = document.createElement('video');
    video.muted = true;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    if (!ctx) {
        throw new Error('Canvas context is not supported.');
    }

    const frameParts: any[] = [];
    
    return new Promise((resolve, reject) => {
        video.onloadedmetadata = async () => {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const videoDuration = video.duration;
            const startTime = range?.start ?? 0;
            const endTime = range?.end ?? videoDuration;
            const duration = endTime - startTime;

            onProgress(0);

            for (let time = startTime; time < endTime; time += secondsPerFrame) {
                try {
                    await seekToTime(video, time);
                    ctx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);
                    const base64Data = canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
                    const timestamp = new Date(time * 1000).toISOString().substr(11, 8);
                    
                    frameParts.push({ text: `Frame at ${timestamp}` });
                    frameParts.push({ inlineData: { mimeType: 'image/jpeg', data: base64Data } });
                    
                    const progress = Math.round(((time - startTime + secondsPerFrame) / duration) * 100);
                    onProgress(Math.min(progress, 100));
                } catch (error) {
                    reject(error);
                    return;
                }
            }
            URL.revokeObjectURL(video.src);
            resolve(frameParts);
        };

        video.onerror = () => {
            reject(new Error('Failed to load video metadata. The file may be corrupt.'));
        };

        video.src = URL.createObjectURL(videoFile);
    });
};

const parseAnalysis = (text: string): { parsedSegments: Segment[], parsedReports: Report[] } => {
    const linesToDetails = (content: string, details: Record<string, string>) => {
        const lines = content.trim().split('\n');
        lines.forEach(line => {
            const parts = line.split(':');
            if (parts.length >= 2) {
                const key = parts[0].trim();
                const value = parts.slice(1).join(':').trim();
                if (key) details[key] = value;
            }
        });
    };

    const parsedReports: Report[] = [];
    const reportBlockRegex = /--- News Segment Report \(((\d{2}:\d{2}:\d{2})\s*-\s*(\d{2}:\d{2}:\d{2}))\) ---([\s\S]*?)(?=--- News Segment Report|\s*$)/g;
    let match;

    while ((match = reportBlockRegex.exec(text)) !== null) {
        const overallTime = match[1].trim();
        const segmentContent = match[4];
        const storyReports = segmentContent.split('--- Story Report ---').filter(s => s.trim() !== '');

        if (storyReports.length > 0) { // Handles both single and multiple story reports
            storyReports.forEach(storyContent => {
                const details: Record<string, string> = {};
                linesToDetails(storyContent, details);
                if (Object.keys(details).length > 0 && details['Story']) {
                    details['Segment Time'] = overallTime;
                    const storyTime = details['Time'] || overallTime;
                    parsedReports.push({ time: storyTime, details });
                }
            });
        } else { // Case where a news segment has no "--- Story Report ---" separator
            const details: Record<string, string> = {};
            linesToDetails(segmentContent, details);
            if (Object.keys(details).length > 0) {
                details['Segment Time'] = overallTime;
                const storyTime = details['Time'] || overallTime;
                parsedReports.push({ time: storyTime, details });
            }
        }
    }
    
    // Create segments based on detailed reports (the preferred, more granular view)
    const newsSegmentsFromReports: Segment[] = parsedReports.map(report => ({
        time: report.time,
        type: 'News',
        details: report.details,
    }));

    // Parse all high-level segments from the timeline summary
    const highLevelSegments: Segment[] = [];
    const segmentRegex = /(\d{2}:\d{2}:\d{2})\s*-\s*(\d{2}:\d{2}:\d{2})\s*:\s*(News|Ad)/gi;
    while ((match = segmentRegex.exec(text)) !== null) {
        highLevelSegments.push({
            time: `${match[1]} - ${match[2]}`,
            type: match[3] as 'News' | 'Ad'
        });
    }
    const adSegments = highLevelSegments.filter(s => s.type === 'Ad');
    
    let finalNewsSegments: Segment[];

    if (newsSegmentsFromReports.length > 0) {
        // If we have detailed reports, use them for the news segments
        finalNewsSegments = newsSegmentsFromReports;
    } else {
        // Otherwise, fall back to the high-level news segments from the summary
        finalNewsSegments = highLevelSegments.filter(s => s.type === 'News');
    }

    const parsedSegments = [...finalNewsSegments, ...adSegments].sort((a, b) => 
        timeToSeconds(a.time.split(' - ')[0]) - timeToSeconds(b.time.split(' - ')[0])
    );

    return { parsedSegments, parsedReports };
};

const VisualTimeline = ({ segments, duration, onSegmentClick }: { segments: Segment[], duration: number, onSegmentClick: (segment: Segment) => void }) => {
    if (!duration || segments.length === 0) return (
      <div className="visual-timeline-container empty">
          <div className="placeholder-text">Timeline will appear here</div>
      </div>
    );

    return (
        <div className="visual-timeline-container">
            {segments.map((segment, index) => {
                const [startTimeStr, endTimeStr] = segment.time.split(' - ');
                const startSeconds = timeToSeconds(startTimeStr);
                const endSeconds = endTimeStr ? timeToSeconds(endTimeStr) : startSeconds + 1; // Default to 1s if no end time
                const segmentDuration = endSeconds - startSeconds;

                const width = (segmentDuration / duration) * 100;
                const left = (startSeconds / duration) * 100;

                const tooltip = `${segment.details?.['Story'] || segment.type}\n${segment.time}`;

                return (
                    <div
                        key={`${segment.time}-${index}`}
                        className={`visual-timeline-segment type-${segment.type.toLowerCase()}`}
                        style={{ left: `${left}%`, width: `${width}%` }}
                        onClick={() => onSegmentClick(segment)}
                        data-tooltip={tooltip}
                    />
                );
            })}
        </div>
    );
};


const App = () => {
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [activeTab, setActiveTab] = useState<'timeline' | 'reports' | 'sources'>('timeline');
  const [selectedReport, setSelectedReport] = useState<Report | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const analysisIntervalRef = useRef<number | null>(null);
  
  const resetAnalysisState = () => {
    setError(null);
    setSegments([]);
    setReports([]);
    setSources([]);
    setProgress(null);
    setActiveTab('timeline');
    setSelectedReport(null);
    setVideoDuration(0);
    setSearchTerm('');
    if (analysisIntervalRef.current) {
      clearInterval(analysisIntervalRef.current);
      analysisIntervalRef.current = null;
    }
  };

  const handleFileChange = (file: File | null) => {
    if (file && file.type.startsWith('video/')) {
      resetAnalysisState();
      setVideoFile(file);
      setVideoSrc(URL.createObjectURL(file));
    } else {
      setError('Please select a valid video file.');
      setVideoFile(null);
      setVideoSrc(null);
    }
  };
  
  const onFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    handleFileChange(event.target.files ? event.target.files[0] : null);
  };

  const handleDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (event.dataTransfer.files?.[0]) {
      handleFileChange(event.dataTransfer.files[0]);
    }
  }, []);

  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  }, []);
  
  const handleDragLeave = useCallback(() => setIsDragging(false), []);
  
  const handleSegmentClick = (segment: Segment) => {
    const startTime = segment.time.split(' - ')[0];
    const seconds = timeToSeconds(startTime);
    if (videoRef.current) {
        videoRef.current.currentTime = seconds;
        videoRef.current.play();
    }
    if(segment.type === 'News' && segment.details) {
        const correspondingReport = reports.find(r => r.details === segment.details);
        if (correspondingReport) {
            setSelectedReport(correspondingReport);
            setActiveTab('reports');
        }
    }
  };
  
  const handleUploadAnother = () => {
    resetAnalysisState();
    setVideoFile(null);
    setVideoSrc(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const analyzeVideo = async () => {
    if (!videoFile) return;
    resetAnalysisState();
    
    try {
      setProgress({ step: 'Step 1/3: Extracting frames...', percent: 0 });
      const frameParts = await processVideoIntoFrames(videoFile, 2, (p) => {
          setProgress({ step: 'Step 1/3: Extracting frames...', percent: p });
      });

      setProgress({ step: 'Step 2/3: Preparing analysis...', percent: 100 });
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const prompt = `You are an expert news content analyst. The source video may be in a language other than English (e.g., Hindi). Your entire output, including all extracted names, locations, and text, must be in English.

I am providing you a sequence of timestamped frames from a video. You are receiving a frame every 2 seconds, providing a dense view of the video content. Your task is to analyze these frames as if you were watching the video and perform the following tasks with high accuracy. Use Google Search grounding to find or verify information that is not explicitly clear in the frames.

Task 1: Segment the video content based on the frames. From the sequence of frames, identify all segments that are news content and all segments that are advertisements. Provide a timeline of these segments in the format: "HH:MM:SS - HH:MM:SS: [News/Ad]". The timestamps correspond to the video's timeline. List each segment on a new line.
Example:
00:00:00 - 00:06:10: News
00:06:10 - 00:06:30: Ad

Task 2: Generate a detailed report for EACH news segment identified in Task 1. For each news segment, start the report with a separator and its corresponding time range, for example: "--- News Segment Report (00:00:00 - 00:06:10) ---". This is crucial for parsing.

IMPORTANT: If a news segment covers multiple distinct and unrelated news stories, you MUST create a separate, complete report for EACH individual story within that time segment. Start each of these individual story reports with a "--- Story Report ---" separator. If there is only one story, you can omit the "--- Story Report ---" separator.

For each story, extract the information based on the following structure. If any piece of information is not present in the frames, use your search capabilities to find it (e.g., search for the program name to find the anchor). If still not found, state "No Data Found".

--- Story Report --- (Use this separator if there are multiple stories in one segment)
Story: [Provide a concise, top-level headline for this specific story.]
Time: [Provide the specific HH:MM:SS - HH:MM:SS time range for THIS story within the larger segment.]
Sub Story: [Provide a detailed summary of THIS news story. Explain its context, key arguments, and events shown. Transcribe and include any specific figures, statistics, or exact data points that appear on screen or are mentioned for THIS story.]
Story Genre: [Categorize THIS story (e.g., Political News, Social Issue, Crime Report).]
Personality: [List all prominent public figures (e.g., politicians, officials) who are either shown or mentioned by name in THIS story. Use search to verify spellings.]
Guest: [List the names of any individuals identified as guests or panelists in THIS story. Use search to find their names if they are mentioned but not shown with a title card.]
Anchor: [Identify the name of the news anchor hosting the program. This might be the same for all stories in a segment.]
Reporter: [Identify the name of any on-field reporter contributing to THIS story.]
Story Format: [Describe the format of THIS story's presentation (e.g., News Report, Interview).]
Telecast Format: [Identify the type of program. This is likely the same for all stories in a segment.]
Live Status: [Determine if the segment is Live or Recorded based on visual cues in the clip.]
Geography: [Identify the primary city, state, or country that is the focus of THIS news story. Use search to get more specific location details if needed.]
Major Graphics: [Transcribe any large, prominent on-screen text graphics relevant to THIS story.]
Ticker Text: [Transcribe the full text of any scrolling news tickers that appear during THIS story. If there are multiple headlines, list them all.]
Logistics: [Note any special production characteristics for THIS story (e.g., Exclusive, Studio reporting).]
Other Details: [List any other relevant on-screen information, such as the Channel Name, Program Name, or visible sponsors. This is likely the same for all stories in a segment.]

Analyze the following frames and provide a single, combined response.`;

      setProgress({ step: 'Step 3/3: Analyzing with AI (this may take a moment)...', percent: 0 });
      
      analysisIntervalRef.current = window.setInterval(() => {
        setProgress(p => p ? { ...p, percent: Math.min(p.percent + 1, 95) } : p);
      }, 800);

      // FIX: Type the API response to ensure type safety for `response.text` and derived data.
      const response: GenerateContentResponse = await ai.models.generateContent({
        model: 'gemini-2.5-pro',
        contents: { parts: [{ text: prompt }, ...frameParts] },
        config: { tools: [{ googleSearch: {} }] },
      });
      
      if (analysisIntervalRef.current) clearInterval(analysisIntervalRef.current);
      analysisIntervalRef.current = null;
      setProgress({ step: 'Parsing results...', percent: 100 });

      const groundingChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (groundingChunks) {
          const webSources = groundingChunks.map((c: any) => c.web).filter(Boolean).map((w: any) => ({ uri: w.uri, title: w.title })).filter((v: any, i: number, s: any[]) => i === s.findIndex((t) => (t.uri === v.uri)));
          setSources(webSources);
      }
      
      const analysisText = response.text;
      if (analysisText) {
        const { parsedSegments, parsedReports } = parseAnalysis(analysisText);
        setSegments(parsedSegments);
        setReports(parsedReports);
        if (parsedSegments.some(s => s.type === 'News') && parsedReports.length === 0) {
            setError("Analysis complete, but could not parse detailed reports. The timeline is still available.");
        }
      } else {
        setError('Failed to get a valid analysis from the AI.');
      }
    } catch (err) {
      console.error(err);
      setError(`An error occurred: ${err instanceof Error ? err.message : 'Unknown error.'}`);
    } finally {
      if (analysisIntervalRef.current) clearInterval(analysisIntervalRef.current);
      analysisIntervalRef.current = null;
      setProgress(null);
    }
  };

  const exportReports = (format: 'csv' | 'json') => {
    if (reports.length === 0) return;

    let content = '';
    let mimeType = '';
    let fileExtension = '';

    if (format === 'json') {
      content = JSON.stringify(reports, null, 2);
      mimeType = 'application/json';
      fileExtension = 'json';
    } else {
      const headers = [...new Set(reports.flatMap(r => Object.keys(r.details)))];
      const headerRow = ['Time', ...headers].join(',');
      const rows = reports.map(report => {
        const values = headers.map(header => {
          const value = report.details[header] || '';
          return `"${value.replace(/"/g, '""')}"`; // Escape quotes and wrap in quotes
        });
        return [`"${report.time}"`, ...values].join(',');
      });
      content = [headerRow, ...rows].join('\n');
      mimeType = 'text/csv;charset=utf-8;';
      fileExtension = 'csv';
    }

    const blob = new Blob([content], { type: mimeType });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `news_reports_${new Date().toISOString()}.${fileExtension}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  
  const handleCopyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text).then(() => {
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 2000);
    }).catch(err => console.error('Failed to copy text: ', err));
  };
  
  const hasResults = segments.length > 0 || reports.length > 0 || sources.length > 0;
  const filteredReports = reports.filter(report => 
    searchTerm === '' || Object.values(report.details).some(value => 
        value.toLowerCase().includes(searchTerm.toLowerCase())
    )
  );

  return (
    <main>
      <div className="left-panel">
        <header><h1>News Content Tagging</h1></header>
        <section className={`upload-section ${isDragging ? 'dragover' : ''}`} onDrop={handleDrop} onDragOver={handleDragOver} onDragLeave={handleDragLeave}>
          {!videoSrc && (
            <>
              <p>Drag & drop a video, or click to select.</p>
              <label htmlFor="file-input" className="file-input-label">Select Video</label>
              <input id="file-input" type="file" accept="video/*" onChange={onFileSelect} disabled={!!progress} ref={fileInputRef} />
            </>
          )}
          {videoSrc && <video className="video-preview" src={videoSrc} controls ref={videoRef} onLoadedMetadata={e => setVideoDuration(e.currentTarget.duration)} />}

          {videoSrc && <VisualTimeline segments={segments} duration={videoDuration} onSegmentClick={handleSegmentClick} />}

          {videoFile && !hasResults && (
            <button className="analyze-button" onClick={analyzeVideo} disabled={!videoFile || !!progress}>
                {progress ? 'Analyzing...' : 'Analyze Video'}
            </button>
          )}

          {hasResults && (
            <button className="analyze-button secondary" onClick={handleUploadAnother}>
                Clear & Upload Another
            </button>
          )}

          {progress && (
            <div className="progress-container">
                <p className="progress-label">{progress.step}</p>
                <div className="progress-bar-background">
                    <div className="progress-bar" style={{ width: `${progress.percent}%` }}></div>
                </div>
            </div>
          )}
          {error && <p className="error-message">{error}</p>}
        </section>
      </div>

      <section className="results-section">
        {hasResults ? (
            <>
              <div className="tabs-container">
                <div className="tabs">
                  <button className={`tab-button ${activeTab === 'timeline' ? 'active' : ''}`} onClick={() => setActiveTab('timeline')}>Timeline</button>
                  <button className={`tab-button ${activeTab === 'reports' ? 'active' : ''}`} onClick={() => { setActiveTab('reports'); setSelectedReport(null); }} disabled={reports.length === 0}>News Reports</button>
                  <button className={`tab-button ${activeTab === 'sources' ? 'active' : ''}`} onClick={() => setActiveTab('sources')} disabled={sources.length === 0}>Sources</button>
                </div>
                <div className="export-container">
                  <details className="export-details">
                    <summary className="export-button">Export</summary>
                    <div className="export-dropdown">
                      <button onClick={() => exportReports('json')}>as JSON</button>
                      <button onClick={() => exportReports('csv')}>as CSV</button>
                    </div>
                  </details>
                </div>
              </div>
              <div className="tab-content">
                {activeTab === 'timeline' && (
                  <ul className="segment-timeline">
                    {segments.map((segment, index) => (
                      <li key={`${segment.time}-${segment.details?.['Story'] || segment.type}-${index}`} className={`segment-item type-${segment.type.toLowerCase()}`} onClick={() => handleSegmentClick(segment)}>
                        <div className="segment-info">
                            <div className="segment-main-info">
                                <span className="story-title">{segment.details?.['Story'] || segment.type}</span>
                                <span className="time">{segment.time}</span>
                                {segment.details?.['Segment Time'] && segment.time !== segment.details['Segment Time'] && (
                                    <span className="time segment-time-overall">Segment: {segment.details['Segment Time']}</span>
                                )}
                            </div>
                          <span className="type-label">{segment.type}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {activeTab === 'reports' && (
                  <div className="reports-container">
                    <div className="reports-toolbar">
                        <input 
                          type="search"
                          placeholder="Search reports..."
                          className="search-input"
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </div>
                    {(selectedReport ? filteredReports.filter(r => r.details === selectedReport.details) : filteredReports).map((report, index) => (
                      <div key={index} className="report-item">
                        <details open>
                          <summary>
                            <div className="summary-title">
                                <span className="story-headline">{report.details['Story'] || 'News Report'}</span>
                                <span className="report-time">{report.time}</span>
                                {report.details['Segment Time'] && report.time !== report.details['Segment Time'] && (
                                    <span className="report-time segment-time-overall">Segment: {report.details['Segment Time']}</span>
                                )}
                            </div>
                          </summary>
                          <div className="report-content">
                            {Object.entries(report.details).map(([key, value]) => (
                              <div className="report-detail-row" key={key}>
                                <strong>{key}:</strong>
                                <span>{value}</span>
                                <button 
                                  className="copy-button" 
                                  title={`Copy ${key}`}
                                  onClick={() => handleCopyToClipboard(value, `${report.time}-${key}`)}
                                >
                                  {copiedKey === `${report.time}-${key}` ? 'Copied!' : (
                                    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>
                                  )}
                                </button>
                              </div>
                            ))}
                          </div>
                        </details>
                      </div>
                    ))}
                    {filteredReports.length === 0 && searchTerm && (
                        <p className="no-results-message">No reports match your search.</p>
                    )}
                  </div>
                )}
                {activeTab === 'sources' && (
                  <div className="sources-container">
                    <ul>
                      {sources.map((source, index) => (
                        <li key={index}><a href={source.uri} target="_blank" rel="noopener noreferrer">{source.title || source.uri}</a></li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </>
        ) : (
          <div className="placeholder">
            <div className="placeholder-icon">📈</div>
            <h3>Your analysis results will appear here.</h3>
            <p>Upload a video and click "Analyze" to get started.</p>
          </div>
        )}
      </section>
    </main>
  );
};

const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(<App />);