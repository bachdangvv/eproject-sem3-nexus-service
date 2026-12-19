/**
 * Anonymous public API client for live tariff plans, cities, and equipment availability.
 */
import type { CityView, PlanView, PublicEquipmentOption } from '../types/nexus';
import { apiRequest } from './apiClient';

export function getPublicPlans(): Promise<PlanView[]> {
  return apiRequest<PlanView[]>('/public/plans');
}

export function getPublicCities(): Promise<CityView[]> {
  return apiRequest<CityView[]>('/public/cities');
}

export function getPublicEquipment(): Promise<PublicEquipmentOption[]> {
  return apiRequest<PublicEquipmentOption[]>('/public/equipment');
}
