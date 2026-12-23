// ==UserScript==
// @name         Gemini Full Session Exporter (HTML / PDF / JSON + Clean-Room Handoff)
// @namespace    local.gemini.full.exporter
// @version      1.7.1
// @description  Export full Gemini sessions as dark-first offline HTML, low-density PDF, JSON, or a 1-click hosted Share Link (BYO endpoint) with Privacy Scrub, plus a live session-depth meter and 1-click Clean-Room Handoff launcher.
// @author       FearTheReaper
// @license      MIT
// @homepageURL  https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter
// @supportURL   https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter/issues
// @updateURL    https://raw.githubusercontent.com/RealFearTheReaper/Gemini-Full-Session-Exporter/main/gemini-full-session-exporter.user.js
// @downloadURL  https://raw.githubusercontent.com/RealFearTheReaper/Gemini-Full-Session-Exporter/main/gemini-full-session-exporter.user.js
// @match        https://gemini.google.com/app*
// @match        https://gemini.google.com/u/*/app*
// @match        https://gemini.google.com/gem/*
// @match        https://gemini.google.com/u/*/gem/*
// @match        https://gemini.google.com/share/*
// @match        https://gemini.google.com/u/*/share/*
// @grant        GM_registerMenuCommand
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @connect      googleusercontent.com
// @connect      ggpht.com
// @connect      google.com
// @connect      *
// @run-at       document-idle
// ==/UserScript==
