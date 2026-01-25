import { MAPBOX_CONFIG } from '@/lib/mapbox';

export interface POI {
  id: string;
  name: string;
  category: string;
  latitude: number;
  longitude: number;
  address?: string;
  distance?: number;
}

export class POIService {
  private static readonly MAPBOX_ACCESS_TOKEN = MAPBOX_CONFIG.accessToken;
  private static readonly MAPBOX_BASE_URL = 'https://api.mapbox.com';

  /**
   * Search for POIs near a location
   */
  static async searchNearby(
    longitude: number,
    latitude: number,
    categories: string[] = ['hospital', 'pharmacy', 'police', 'fire_station'],
    radius: number = 5000, // meters
    limit: number = 20
  ): Promise<POI[]> {
    try {
      const categoriesParam = categories.join(',');
      const url = `${this.MAPBOX_BASE_URL}/geocoding/v5/mapbox.places/${longitude},${latitude}.json?access_token=${this.MAPBOX_ACCESS_TOKEN}&types=${categoriesParam}&limit=${limit}&radius=${radius}`;

      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`POI search failed: ${response.statusText}`);
      }

      const data = await response.json();
      
      return data.features.map((feature: any, index: number) => ({
        id: `poi-${feature.id || index}`,
        name: feature.text || feature.place_name,
        category: this.getCategoryFromType(feature.properties?.category || feature.properties?.type),
        latitude: feature.center[1],
        longitude: feature.center[0],
        address: feature.place_name,
        distance: feature.properties?.distance ? feature.properties.distance / 1000 : undefined // Convert to km
      }));
    } catch (error) {
      console.error('POI search error:', error);
      return [];
    }
  }

  /**
   * Search for specific POI types
   */
  static async searchPOI(
    query: string,
    longitude?: number,
    latitude?: number,
    types: string[] = ['poi'],
    limit: number = 10
  ): Promise<POI[]> {
    try {
      let url: string;
      
      if (longitude && latitude) {
        // Proximity search
        url = `${this.MAPBOX_BASE_URL}/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?access_token=${this.MAPBOX_ACCESS_TOKEN}&proximity=${longitude},${latitude}&types=${types.join(',')}&limit=${limit}`;
      } else {
        // General search
        url = `${this.MAPBOX_BASE_URL}/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?access_token=${this.MAPBOX_ACCESS_TOKEN}&types=${types.join(',')}&limit=${limit}`;
      }

      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`POI search failed: ${response.statusText}`);
      }

      const data = await response.json();
      
      return data.features
        .filter((feature: any) => feature.properties?.category || feature.properties?.type)
        .map((feature: any, index: number) => ({
          id: `poi-${feature.id || index}`,
          name: feature.text || feature.place_name,
          category: this.getCategoryFromType(feature.properties?.category || feature.properties?.type),
          latitude: feature.center[1],
          longitude: feature.center[0],
          address: feature.place_name
        }));
    } catch (error) {
      console.error('POI search error:', error);
      return [];
    }
  }

  /**
   * Get category from Mapbox type
   */
  private static getCategoryFromType(type: string): string {
    const categoryMap: { [key: string]: string } = {
      'hospital': 'Hospital',
      'pharmacy': 'Pharmacy',
      'police': 'Police Station',
      'fire_station': 'Fire Station',
      'ambulance': 'Ambulance',
      'clinic': 'Clinic',
      'doctor': 'Doctor',
      'dentist': 'Dentist',
      'veterinary': 'Veterinary',
      'gas_station': 'Gas Station',
      'restaurant': 'Restaurant',
      'hotel': 'Hotel',
      'bank': 'Bank',
      'atm': 'ATM',
      'school': 'School',
      'university': 'University'
    };

    return categoryMap[type] || type.charAt(0).toUpperCase() + type.slice(1);
  }

  /**
   * Get POI icon based on category
   */
  static getPOIIcon(category: string): string {
    const iconMap: { [key: string]: string } = {
      'Hospital': '🏥',
      'Pharmacy': '💊',
      'Police Station': '🚔',
      'Fire Station': '🚒',
      'Ambulance': '🚑',
      'Clinic': '🏥',
      'Doctor': '👨‍⚕️',
      'Dentist': '🦷',
      'Veterinary': '🐾',
      'Gas Station': '⛽',
      'Restaurant': '🍽️',
      'Hotel': '🏨',
      'Bank': '🏦',
      'ATM': '💳',
      'School': '🏫',
      'University': '🎓'
    };

    return iconMap[category] || '📍';
  }
}
