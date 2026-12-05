"use client";

import React from "react";
import {
  Apple,
  ArrowRight,
  Ban,
  Bed,
  Bell,
  BookOpen,
  Car,
  Check,
  Clock,
  Cookie,
  CupSoda,
  Droplets,
  Ear,
  Flag,
  Frown,
  Hand,
  Headphones,
  Heart,
  HelpCircle,
  Home,
  Leaf,
  LifeBuoy,
  MapPin,
  Meh,
  Milk,
  Moon,
  Music,
  PauseCircle,
  Pencil,
  PlusCircle,
  Puzzle,
  School,
  ShoppingBag,
  Shuffle,
  Smile,
  Snowflake,
  Sparkles,
  Star,
  Sun,
  Tablet,
  ThumbsUp,
  Trees,
  Tv,
  User,
  Users,
  Utensils,
  Volume2,
  X,
  Zap,
  Bandage,
  Bird,
  Cat,
  Dog,
  Fish,
  ShieldAlert,
} from "lucide-react";

export const SYMBOL_CATALOG: Array<{ key: string; label: string }> = [
  { key: "me", label: "Me / I" },
  { key: "point-you", label: "You" },
  { key: "hand-reach", label: "Want" },
  { key: "star-hand", label: "Need" },
  { key: "life-buoy", label: "Help" },
  { key: "stop-hand", label: "Stop" },
  { key: "plus-circle", label: "More" },
  { key: "check-yes", label: "Yes" },
  { key: "cross-no", label: "No" },
  { key: "no-want", label: "Don't Want" },
  { key: "arrow-go", label: "Go" },
  { key: "flag-done", label: "Finished" },
  { key: "thumbs-up", label: "Like" },
  { key: "heart", label: "Love / Feelings" },
  { key: "toilet", label: "Toilet" },
  { key: "hands-please", label: "Please" },
  { key: "pause-break", label: "Break" },
  { key: "clock-wait", label: "Wait / Clock" },
  { key: "smile-thanks", label: "Thank You" },
  { key: "shuffle", label: "Different" },
  { key: "bolt", label: "Quick Phrase" },
  { key: "ear-loud", label: "Too Loud" },
  { key: "headphones", label: "Ear Defenders" },
  { key: "bandage", label: "Hurt / Pain" },
  { key: "hug", label: "Hug" },
  { key: "space", label: "Need Space" },
  { key: "wave", label: "Hello" },
  { key: "water", label: "Water / Rain" },
  { key: "juice", label: "Juice" },
  { key: "milk", label: "Milk" },
  { key: "apple", label: "Apple / Food" },
  { key: "banana", label: "Banana" },
  { key: "bread", label: "Toast / Bread" },
  { key: "bowl", label: "Pasta / Bowl" },
  { key: "cookie", label: "Biscuit / Snack" },
  { key: "snack-bag", label: "Crisps / Bag" },
  { key: "face-happy", label: "Happy" },
  { key: "face-sad", label: "Sad" },
  { key: "face-angry", label: "Angry" },
  { key: "face-scared", label: "Scared" },
  { key: "leaf-calm", label: "Calm" },
  { key: "moon-sleep", label: "Tired / Night" },
  { key: "sun", label: "Sun / Hot" },
  { key: "snowflake", label: "Cold" },
  { key: "tablet", label: "Tablet" },
  { key: "music", label: "Music / Drum" },
  { key: "book", label: "Book / Read" },
  { key: "puzzle", label: "Puzzle / Play" },
  { key: "blocks", label: "Blocks" },
  { key: "swing", label: "Swing / Park" },
  { key: "bounce", label: "Trampoline" },
  { key: "pencil", label: "Draw / Write" },
  { key: "ball", label: "Ball" },
  { key: "tv", label: "TV" },
  { key: "tree", label: "Outside / Tree" },
  { key: "home-board", label: "Home" },
  { key: "school", label: "School" },
  { key: "bed", label: "Bed" },
  { key: "car", label: "Car" },
  { key: "person-mum", label: "Mum" },
  { key: "person-dad", label: "Dad" },
  { key: "users", label: "Friends / People" },
  { key: "map-pin", label: "Places" },
  { key: "ear-listen", label: "Listen" },
  { key: "help-circle", label: "Question" },
  { key: "cat", label: "Cat" },
  { key: "dog", label: "Dog" },
  { key: "fish", label: "Fish" },
  { key: "bird", label: "Bird" },
  { key: "bell", label: "Chime / Bell" },
  { key: "sparkles", label: "Star / Sparkle" },
];

interface AacSymbolProps {
  symbolKey: string;
  imagePathname?: string | null;
  label?: string;
  size?: number;
  className?: string;
}

export function AacSymbol({
  symbolKey,
  imagePathname,
  label,
  size = 38,
  className = "",
}: AacSymbolProps) {
  if (imagePathname) {
    return (
      <img
        src={`/api/media?pathname=${encodeURIComponent(imagePathname)}`}
        alt={label ?? symbolKey}
        className={`rounded-xl object-cover shadow-xs ${className}`}
        style={{ width: size + 14, height: size + 14 }}
      />
    );
  }

  const iconProps = {
    size,
    strokeWidth: 2.25,
    className: `shrink-0 ${className}`,
    "aria-hidden": true as const,
  };

  switch (symbolKey) {
    case "me":
    case "person-mum":
    case "person-dad":
      return <User {...iconProps} />;
    case "point-you":
    case "users":
      return <Users {...iconProps} />;
    case "hand-reach":
    case "hands-please":
    case "wave":
      return <Hand {...iconProps} />;
    case "stop-hand":
      return <ShieldAlert {...iconProps} />;
    case "star-hand":
      return <Star {...iconProps} />;
    case "life-buoy":
      return <LifeBuoy {...iconProps} />;
    case "plus-circle":
      return <PlusCircle {...iconProps} />;
    case "check-yes":
      return <Check {...iconProps} />;
    case "cross-no":
      return <X {...iconProps} />;
    case "no-want":
      return <Ban {...iconProps} />;
    case "arrow-go":
      return <ArrowRight {...iconProps} />;
    case "flag-done":
      return <Flag {...iconProps} />;
    case "thumbs-up":
      return <ThumbsUp {...iconProps} />;
    case "heart":
    case "hug":
      return <Heart {...iconProps} />;
    case "toilet":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <rect x="6" y="3" width="5" height="8" rx="1.2" />
          <path d="M5 11h14a1 1 0 0 1 1 1v1a6 6 0 0 1-6 6h-3a6 6 0 0 1-6-6v-2z" />
          <path d="M8 19l-1 2h10l-1-2" />
        </svg>
      );
    case "pause-break":
      return <PauseCircle {...iconProps} />;
    case "clock-wait":
      return <Clock {...iconProps} />;
    case "smile-thanks":
    case "face-happy":
      return <Smile {...iconProps} />;
    case "face-sad":
      return <Frown {...iconProps} />;
    case "face-angry":
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`shrink-0 ${className}`}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9.5" />
          <path d="M8 9l2.5 1.5" />
          <path d="M16 9l-2.5 1.5" />
          <path d="M8.5 16.5c1-1.4 2.2-2 3.5-2s2.5.6 3.5 2" />
        </svg>
      );
    case "face-scared":
      return <Meh {...iconProps} />;
    case "shuffle":
      return <Shuffle {...iconProps} />;
    case "bolt":
      return <Zap {...iconProps} />;
    case "ear-loud":
      return <Volume2 {...iconProps} />;
    case "ear-listen":
      return <Ear {...iconProps} />;
    case "headphones":
      return <Headphones {...iconProps} />;
    case "bandage":
      return <Bandage {...iconProps} />;
    case "space":
      return <ShieldAlert {...iconProps} />;
    case "water":
      return <Droplets {...iconProps} />;
    case "juice":
      return <CupSoda {...iconProps} />;
    case "milk":
      return <Milk {...iconProps} />;
    case "apple":
      return <Apple {...iconProps} />;
    case "banana":
      return <Smile {...iconProps} />;
    case "bread":
    case "bowl":
      return <Utensils {...iconProps} />;
    case "cookie":
      return <Cookie {...iconProps} />;
    case "snack-bag":
    case "bag":
      return <ShoppingBag {...iconProps} />;
    case "leaf-calm":
      return <Leaf {...iconProps} />;
    case "moon-sleep":
      return <Moon {...iconProps} />;
    case "sun":
      return <Sun {...iconProps} />;
    case "snowflake":
      return <Snowflake {...iconProps} />;
    case "tablet":
      return <Tablet {...iconProps} />;
    case "music":
      return <Music {...iconProps} />;
    case "book":
      return <BookOpen {...iconProps} />;
    case "puzzle":
    case "blocks":
      return <Puzzle {...iconProps} />;
    case "swing":
    case "tree":
    case "park":
      return <Trees {...iconProps} />;
    case "bounce":
    case "ball":
      return <Sparkles {...iconProps} />;
    case "pencil":
      return <Pencil {...iconProps} />;
    case "tv":
      return <Tv {...iconProps} />;
    case "home-board":
      return <Home {...iconProps} />;
    case "school":
      return <School {...iconProps} />;
    case "bed":
      return <Bed {...iconProps} />;
    case "car":
      return <Car {...iconProps} />;
    case "map-pin":
      return <MapPin {...iconProps} />;
    case "help-circle":
      return <HelpCircle {...iconProps} />;
    case "cat":
      return <Cat {...iconProps} />;
    case "dog":
      return <Dog {...iconProps} />;
    case "fish":
      return <Fish {...iconProps} />;
    case "bird":
      return <Bird {...iconProps} />;
    case "bell":
      return <Bell {...iconProps} />;
    default:
      return <Sparkles {...iconProps} />;
  }
}
