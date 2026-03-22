/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useCallback, useRef, useMemo } from 'react';
import { GoogleGenAI, Type } from "@google/genai";
import { 
  Upload, 
  FileText, 
  Image as ImageIcon, 
  X, 
  Loader2, 
  Download, 
  Copy,
  Check,
  AlertCircle,
  Table as TableIcon,
  CheckCircle2,
  TrendingUp,
  TrendingDown,
  Wallet,
  Calendar,
  Plus,
  Zap
} from 'lucide-react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import Papa from 'papaparse';
import { motion, AnimatePresence } from 'motion/react';

// Utility for tailwind classes
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface Transaction {
  date: string;
  description: string;
  amount: number;
  category: string;
  notes: string;
}

interface FileWithPreview {
  file: File;
  preview: string;
  type: 'image' | 'pdf';
}

export default function App() {
  const [files, setFiles] = useState<FileWithPreview[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [results, setResults] = useState<Transaction[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string>('');
  const [completedFiles, setCompletedFiles] = useState(0);
  const [isCopied, setIsCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const newFiles = Array.from(e.target.files).map((file: File) => ({
        file,
        preview: URL.createObjectURL(file),
        type: file.type.includes('pdf') ? 'pdf' as const : 'image' as const
      }));
      setFiles(prev => [...prev, ...newFiles]);
    }
  };

  const removeFile = (index: number) => {
    setFiles(prev => {
      const newFiles = [...prev];
      URL.revokeObjectURL(newFiles[index].preview);
      newFiles.splice(index, 1);
      return newFiles;
    });
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files) {
      const newFiles = Array.from(e.dataTransfer.files).map((file: File) => ({
        file,
        preview: URL.createObjectURL(file),
        type: file.type.includes('pdf') ? 'pdf' as const : 'image' as const
      }));
      setFiles(prev => [...prev, ...newFiles]);
    }
  }, []);

  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const base64 = (reader.result as string).split(',')[1];
        resolve(base64);
      };
      reader.onerror = error => reject(error);
    });
  };

  const processOCR = async () => {
    if (files.length === 0) return;

    setIsProcessing(true);
    setError(null);
    setResults([]);
    setCompletedFiles(0);
    setProgress('Initializing Gemini 3.0 Flash...');

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
      const allExtractedData: Transaction[] = [];

      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        setProgress(`Processing file ${i + 1} of ${files.length}: ${f.file.name}`);
        
        const base64 = await fileToBase64(f.file);
        const response = await ai.models.generateContent({
          model: "gemini-3-flash-preview",
          contents: [
            {
              role: 'user',
              parts: [
                {
                  inlineData: {
                    data: base64,
                    mimeType: f.file.type
                  }
                },
                {
                  text: `Extract all transactions from this bank statement document. 
                  Requirements:
                  - Date format: YYYY-MM-DD
                  - Amount: Positive for deposits/credits, negative for expenses/debits.
                  - Category: Auto-detect (groceries, dining, transport, salary, bills, etc.)
                  - Skip headers, totals, and non-transaction rows.
                  - Return the data as a JSON array of objects with keys: date, description, amount, category, notes.`
                }
              ]
            }
          ],
          config: {
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  date: { type: Type.STRING, description: "Transaction date in YYYY-MM-DD format" },
                  description: { type: Type.STRING, description: "Transaction title or description" },
                  amount: { type: Type.NUMBER, description: "Transaction amount (negative for expenses, positive for deposits)" },
                  category: { type: Type.STRING, description: "Auto-detected category" },
                  notes: { type: Type.STRING, description: "Any additional notes about the transaction" }
                },
                required: ["date", "description", "amount", "category", "notes"]
              }
            }
          }
        });

        const fileData = JSON.parse(response.text || "[]");
        allExtractedData.push(...fileData);
        setCompletedFiles(i + 1);
      }

      setResults(allExtractedData);
      setProgress('Extraction complete.');
    } catch (err: any) {
      console.error('OCR Error:', err);
      setError(err.message || 'Failed to process documents. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadCSV = () => {
    if (results.length === 0) return;
    const csv = Papa.unparse(results);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `bank_transactions_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const copyToClipboard = async () => {
    if (results.length === 0) return;
    
    // Format as TSV for Google Sheets compatibility
    const headers = ['Date', 'Description', 'Amount', 'Category', 'Notes'];
    const rows = results.map(tx => [
      tx.date,
      tx.description,
      tx.amount.toString(),
      tx.category,
      tx.notes
    ]);
    
    const tsvContent = [headers, ...rows]
      .map(row => row.join('\t'))
      .join('\n');

    try {
      await navigator.clipboard.writeText(tsvContent);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const [sampleImage, setSampleImage] = useState<string | null>(null);
  const [isGeneratingSample, setIsGeneratingSample] = useState(false);

  const generateSample = async () => {
    setIsGeneratingSample(true);
    setError(null);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: [{
          text: 'A clean, professional bank statement document on a white background. It should show a table of transactions with columns for Date, Description, and Amount. Include 5-7 realistic transactions like "Starbucks", "Amazon", "Monthly Salary", "Rent Payment". The layout should look like a standard monthly statement from a modern bank.'
        }],
        config: {
          imageConfig: {
            aspectRatio: "3:4"
          }
        }
      });

      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData) {
          const base64 = part.inlineData.data;
          setSampleImage(`data:image/png;base64,${base64}`);
          break;
        }
      }
    } catch (err: any) {
      console.error('Sample Generation Error:', err);
      setError('Failed to generate sample statement. Please try uploading your own.');
    } finally {
      setIsGeneratingSample(false);
    }
  };

  const useSample = async () => {
    if (!sampleImage) return;
    
    // Convert base64 to File object
    const res = await fetch(sampleImage);
    const blob = await res.blob();
    const file = new File([blob], "sample_statement.png", { type: "image/png" });
    
    const newFile = {
      file,
      preview: sampleImage,
      type: 'image' as const
    };
    
    setFiles(prev => [...prev, newFile]);
    setSampleImage(null);
  };

  const summary = React.useMemo(() => {
    return results.reduce((acc, tx) => {
      if (tx.amount > 0) acc.income += tx.amount;
      else acc.spending += tx.amount;
      return acc;
    }, { income: 0, spending: 0 });
  }, [results]);

  return (
    <div className="min-h-screen flex flex-col selection:bg-emerald-500/30">
      <div className="atmosphere" />
      
      {/* Cinematic Header */}
      <header className="sticky top-0 z-50 border-b border-white/5 bg-black/20 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 bg-emerald-500 rounded-full flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.3)]">
              <Wallet className="text-black" size={20} />
            </div>
            <div>
              <h1 className="font-serif italic text-2xl tracking-tight leading-none">Lumina</h1>
              <p className="font-mono text-[9px] uppercase tracking-[0.3em] opacity-40 mt-1">Statement Intelligence</p>
            </div>
          </div>

          <div className="flex gap-3">
            <AnimatePresence>
              {results.length > 0 && (
                <motion.div 
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 20 }}
                  className="flex gap-3"
                >
                  <button
                    onClick={copyToClipboard}
                    className={cn(
                      "flex items-center gap-2 px-5 py-2.5 rounded-full border border-white/10 font-mono text-[10px] uppercase tracking-widest transition-all",
                      isCopied ? "bg-emerald-500 text-black border-emerald-500" : "bg-white/5 hover:bg-white/10"
                    )}
                  >
                    {isCopied ? <Check size={14} /> : <Copy size={14} />}
                    {isCopied ? "Copied" : "Copy TSV"}
                  </button>
                  <button
                    onClick={downloadCSV}
                    className="flex items-center gap-2 px-5 py-2.5 bg-white text-black rounded-full font-mono text-[10px] uppercase tracking-widest hover:bg-emerald-400 transition-colors"
                  >
                    <Download size={14} />
                    Export CSV
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-6 space-y-12">
        {/* Upload Section */}
        <section className="space-y-6">
          <div className="flex items-center gap-4">
            <span className="font-serif italic text-2xl opacity-40">01</span>
            <h2 className="font-mono text-xs uppercase tracking-[0.3em] opacity-60">Upload Documents</h2>
          </div>
          
          <div 
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
            onClick={() => fileInputRef.current?.click()}
            className="glass-panel p-16 flex flex-col items-center justify-center cursor-pointer hover:bg-white/5 transition-all group relative overflow-hidden border-dashed border-2 border-white/10"
          >
            <div className="absolute inset-0 bg-gradient-to-br from-[var(--color-accent)]/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
            <input 
              type="file" 
              ref={fileInputRef} 
              onChange={handleFileChange} 
              multiple 
              accept="image/*,application/pdf" 
              className="hidden" 
            />
            <div className="relative z-10 flex flex-col items-center gap-4">
              <div className="w-16 h-16 rounded-full bg-white/5 flex items-center justify-center group-hover:scale-110 transition-transform duration-500">
                <Upload className="text-[var(--color-accent)]" size={32} />
              </div>
              <div className="text-center space-y-1">
                <p className="text-xl font-light tracking-wide">Drop bank statements here</p>
                <p className="text-sm opacity-40 font-mono uppercase tracking-widest">PDF, PNG, JPG, WEBP</p>
              </div>
            </div>
          </div>

          {/* Sample Generation */}
          {!sampleImage && !isGeneratingSample && files.length === 0 && (
            <div className="flex justify-center">
              <button 
                onClick={generateSample}
                className="text-[10px] uppercase tracking-[0.4em] opacity-40 hover:opacity-100 transition-opacity flex items-center gap-2"
              >
                <div className="w-8 h-[1px] bg-white/20" />
                Generate Sample Statement
                <div className="w-8 h-[1px] bg-white/20" />
              </button>
            </div>
          )}

          {isGeneratingSample && (
            <div className="flex flex-col items-center justify-center py-8 space-y-4 opacity-50">
              <Loader2 className="animate-spin text-[var(--color-accent)]" size={24} />
              <p className="font-mono text-[10px] uppercase tracking-[0.3em]">Generating realistic sample...</p>
            </div>
          )}

          {sampleImage && (
            <div className="glass-panel p-6 space-y-6 animate-in fade-in zoom-in-95 duration-500">
              <div className="flex justify-between items-center border-b border-white/10 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-2 h-2 rounded-full bg-[var(--color-accent)] animate-pulse" />
                  <h3 className="font-serif italic text-lg">Generated Sample Statement</h3>
                </div>
                <button 
                  onClick={() => setSampleImage(null)} 
                  className="opacity-40 hover:opacity-100 transition-opacity p-2 hover:bg-white/5 rounded-full"
                >
                  <X size={18}/>
                </button>
              </div>
              <div className="aspect-[3/4] max-w-xs mx-auto border border-[var(--color-line)] overflow-hidden">
                <img src={sampleImage} alt="Sample Statement" className="w-full h-full object-contain" />
              </div>
              <div className="flex justify-center">
                <button 
                  onClick={useSample}
                  className="px-6 py-2 bg-[var(--color-ink)] text-[var(--color-bg)] font-mono text-xs uppercase tracking-widest"
                >
                  Use this sample for OCR
                </button>
              </div>
            </div>
          )}

          {files.length > 0 && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-6">
                {files.map((file, idx) => (
                  <div key={idx} className="relative aspect-[3/4] glass-panel group overflow-hidden border-white/10 hover:border-[var(--color-accent)]/30 transition-colors">
                    {file.type === 'pdf' ? (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-white/5">
                        <FileText size={32} className="mb-3 opacity-30 group-hover:text-[var(--color-accent)] group-hover:opacity-100 transition-all" />
                        <span className="text-[10px] font-mono break-all line-clamp-2 opacity-40 group-hover:opacity-100 transition-opacity">{file.file.name}</span>
                      </div>
                    ) : (
                      <div className="w-full h-full relative">
                        <img src={file.preview} alt="preview" className="w-full h-full object-cover opacity-60 group-hover:opacity-100 transition-opacity duration-500" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                      </div>
                    )}
                    <button 
                      onClick={(e) => { e.stopPropagation(); removeFile(idx); }}
                      className="absolute top-2 right-2 p-1.5 bg-red-500/80 text-white rounded-full opacity-0 group-hover:opacity-100 transition-all hover:bg-red-500 scale-75 group-hover:scale-100"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                
                {/* Add More Button */}
                <button 
                  onClick={() => fileInputRef.current?.click()}
                  className="aspect-[3/4] glass-panel flex flex-col items-center justify-center opacity-30 hover:opacity-100 transition-all hover:bg-white/5 border-dashed border-2 border-white/10"
                >
                  <div className="w-10 h-10 rounded-full bg-white/5 flex items-center justify-center mb-3">
                    <Plus size={20} />
                  </div>
                  <span className="font-mono text-[10px] uppercase tracking-widest">Add More</span>
                </button>
              </div>
              
              <div className="flex justify-center gap-6">
                <button
                  onClick={() => setFiles([])}
                  className="px-8 py-3 border border-white/10 text-white/40 font-mono text-xs tracking-[0.3em] hover:text-red-400 hover:border-red-400/30 transition-all uppercase rounded-full"
                >
                  Clear All
                </button>
                <button
                  onClick={processOCR}
                  disabled={isProcessing}
                  className="px-10 py-3 bg-[var(--color-ink)] text-[var(--color-bg)] font-mono text-xs tracking-[0.3em] hover:bg-[var(--color-accent)] hover:text-white transition-all uppercase rounded-full flex items-center gap-3 disabled:opacity-50 disabled:cursor-not-allowed group"
                >
                  {isProcessing ? (
                    <Loader2 className="animate-spin" size={16} />
                  ) : (
                    <Zap size={16} className="group-hover:fill-current" />
                  )}
                  START EXTRACTION ({files.length} {files.length === 1 ? 'FILE' : 'FILES'})
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Processing State */}
        {isProcessing && (
          <section className="py-20 glass-panel flex flex-col items-center justify-center space-y-10 animate-in fade-in duration-700 relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-b from-[var(--color-accent)]/5 to-transparent" />
            
            <div className="relative w-32 h-32 flex items-center justify-center">
              <div className="absolute inset-0 border-4 border-white/5 rounded-full" />
              <div 
                className="absolute inset-0 border-4 border-[var(--color-accent)] rounded-full transition-all duration-500 ease-out"
                style={{ 
                  clipPath: `inset(0 0 0 0)`,
                  maskImage: `conic-gradient(black ${(completedFiles / files.length) * 100}%, transparent 0)`
                }}
              />
              <Loader2 className="animate-spin absolute inset-0 opacity-10" size={128} strokeWidth={0.5} />
              <div className="text-center relative z-10">
                <span className="text-4xl font-serif italic tracking-tighter">{completedFiles}</span>
                <span className="text-xs opacity-40 block font-mono mt-1 tracking-widest">/ {files.length}</span>
              </div>
            </div>
            
            <div className="w-full max-w-md px-8 space-y-4 relative z-10">
              <div className="flex justify-between font-mono text-[10px] uppercase tracking-[0.3em] opacity-40">
                <span>Processing Intelligence</span>
                <span>{Math.round((completedFiles / files.length) * 100)}%</span>
              </div>
              <div className="h-[2px] bg-white/5 w-full overflow-hidden rounded-full">
                <div 
                  className="h-full bg-gradient-to-r from-[var(--color-accent)] to-emerald-400 transition-all duration-700 ease-out shadow-[0_0_10px_rgba(16,185,129,0.5)]"
                  style={{ width: `${(completedFiles / files.length) * 100}%` }}
                />
              </div>
              <div className="flex justify-between font-mono text-[9px] uppercase tracking-[0.2em]">
                <div className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-[var(--color-accent)]" />
                  <span className="text-[var(--color-accent)]">Done: {completedFiles}</span>
                </div>
                <div className="flex items-center gap-2 opacity-40">
                  <div className="w-1.5 h-1.5 rounded-full bg-white/20" />
                  <span>Next: {files.length - completedFiles}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center gap-2">
              <p className="font-serif italic text-xl tracking-wide animate-pulse text-white/80">{progress}</p>
              <p className="font-mono text-[9px] uppercase tracking-[0.4em] opacity-30">Neural Engine Active</p>
            </div>
          </section>
        )}

        {/* Error State */}
        {error && (
          <section className="p-8 glass-panel border-red-500/30 bg-red-500/5 text-red-200 flex items-start gap-6 animate-in slide-in-from-top-4 duration-500">
            <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center shrink-0">
              <AlertCircle className="text-red-500" size={24} />
            </div>
            <div className="space-y-2">
              <h3 className="font-serif italic text-xl">Extraction Interrupted</h3>
              <p className="text-sm font-mono opacity-70 leading-relaxed">{error}</p>
              <button 
                onClick={() => setError(null)}
                className="text-[10px] uppercase tracking-widest border-b border-red-500/30 pb-1 hover:border-red-500 transition-colors mt-2"
              >
                Dismiss Error
              </button>
            </div>
          </section>
        )}

        {/* Results Section */}
        {results.length > 0 && (
          <section className="space-y-16 animate-in fade-in slide-in-from-bottom-8 duration-1000">
            {/* Summary Dashboard */}
            <div className="space-y-6">
              <div className="flex items-center gap-4">
                <span className="font-serif italic text-2xl opacity-40">02</span>
                <h2 className="font-mono text-xs uppercase tracking-[0.3em] opacity-60">Statement Summary</h2>
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-4 gap-px bg-white/10 glass-panel overflow-hidden border-white/10">
                <div className="bg-[#0A0A0A] p-8 space-y-2">
                  <p className="font-mono text-[10px] opacity-40 uppercase tracking-[0.2em]">Total Records</p>
                  <p className="text-5xl font-serif italic tracking-tighter">{results.length}</p>
                </div>
                <div className="bg-[#0A0A0A] p-8 space-y-2">
                  <p className="font-mono text-[10px] opacity-40 uppercase tracking-[0.2em] text-emerald-400">Total Income</p>
                  <p className="text-5xl font-serif italic text-emerald-400 tracking-tighter">
                    +{summary.income.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="bg-[#0A0A0A] p-8 space-y-2">
                  <p className="font-mono text-[10px] opacity-40 uppercase tracking-[0.2em] text-red-400">Total Spending</p>
                  <p className="text-5xl font-serif italic text-red-400 tracking-tighter">
                    {summary.spending.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
                <div className="bg-[#0A0A0A] p-8 space-y-2">
                  <p className="font-mono text-[10px] opacity-40 uppercase tracking-[0.2em]">Net Balance</p>
                  <p className={cn(
                    "text-5xl font-serif italic tracking-tighter",
                    (summary.income + summary.spending) >= 0 ? "text-emerald-400" : "text-red-400"
                  )}>
                    {(summary.income + summary.spending).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <span className="font-serif italic text-2xl opacity-40">03</span>
                  <h2 className="font-mono text-xs uppercase tracking-[0.3em] opacity-60">Transaction Details</h2>
                </div>
              </div>

              <div className="glass-panel overflow-hidden border-white/10">
                {/* Table Header */}
                <div className="grid grid-cols-[120px_1fr_120px_150px_1fr] border-b border-white/10 bg-white/5">
                  <div className="col-header py-4 px-6">Date</div>
                  <div className="col-header py-4 px-6">Description</div>
                  <div className="col-header py-4 px-6 text-right">Amount</div>
                  <div className="col-header py-4 px-6">Category</div>
                  <div className="col-header py-4 px-6">Notes</div>
                </div>

                {/* Table Body */}
                <div className="max-h-[700px] overflow-y-auto divide-y divide-white/5">
                  {results.map((tx, idx) => (
                    <div key={idx} className="data-row hover:bg-white/[0.02] transition-colors">
                      <div className="data-value py-4 px-6 opacity-60">{tx.date}</div>
                      <div className="data-value py-4 px-6 font-light tracking-wide truncate" title={tx.description}>{tx.description}</div>
                      <div className={cn(
                        "data-value py-4 px-6 text-right font-mono",
                        tx.amount < 0 ? "text-red-400" : "text-emerald-400"
                      )}>
                        {tx.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="data-value py-4 px-6">
                        <span className="px-3 py-1 bg-white/5 text-[9px] uppercase tracking-[0.2em] font-mono border border-white/10 rounded-full">
                          {tx.category}
                        </span>
                      </div>
                      <div className="data-value py-4 px-6 text-xs opacity-30 italic font-serif">{tx.notes || '—'}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>
        )}

        {/* Empty State */}
        {!isProcessing && files.length === 0 && results.length === 0 && (
          <section className="py-32 flex flex-col items-center justify-center opacity-20 space-y-4">
            <div className="w-24 h-24 rounded-full border border-white/20 flex items-center justify-center">
              <TableIcon size={40} strokeWidth={1} />
            </div>
            <div className="text-center">
              <p className="font-serif italic text-2xl tracking-wide">Awaiting Intelligence</p>
              <p className="font-mono text-[10px] uppercase tracking-[0.4em] mt-2">Upload documents to begin extraction</p>
            </div>
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="py-12 border-t border-white/5 mt-20">
        <div className="max-w-6xl mx-auto px-6 flex flex-col md:flex-row justify-between items-center gap-8">
          <div className="flex items-center gap-4">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[var(--color-accent)] to-emerald-400 flex items-center justify-center">
              <Zap size={16} className="text-white" />
            </div>
            <span className="font-serif italic text-lg tracking-tight">Lumina Intelligence</span>
          </div>
          
          <div className="flex items-center gap-12 font-mono text-[9px] uppercase tracking-[0.4em] opacity-30">
            <span className="hover:opacity-100 transition-opacity cursor-pointer">Privacy Protocol</span>
            <span className="hover:opacity-100 transition-opacity cursor-pointer">Neural Systems</span>
            <span className="hover:opacity-100 transition-opacity cursor-pointer">© 2026 Lumina</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
